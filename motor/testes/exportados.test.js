// R7, nomes importados que o pacote instalado não exporta. Cada regra tem o caso que acha o problema e fixtures de falso positivo
// que NÃO podem achar nada: reexport, CommonJS (padrão e nomeado), tipos em @types, subcaminhos de "exports", import de tipo, namespace.
// O que não dá para decidir lendo o disco vira observação, nunca suspeita; e sem --carregar-dependencias nenhum código de
// pacote é executado.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { cliJson, criarProjeto, pythonExiste } from './ajuda.js';
import { DIRS_FORA_DO_INVENTARIO, listarArquivos } from '../src/util.js';
import { analisarNode } from '../src/dependencias.js';
import {
  achadosDoCarregamento,
  achadosDoCarregamentoPython,
  analisarNomesImportados,
  comandoDeCarregamentoNode,
  comandoDeCarregamentoPython,
  importacoesNomeadas,
  lerCarregamentoNode,
  lerCarregamentoPython,
  lerExportacoes,
  pendentesDePython,
} from '../src/exportados.js';
import { decidir } from '../src/decidir.js';

const PJ = (extra = {}) => JSON.stringify({ name: 'p', version: '0.0.0', private: true, type: 'module', ...extra });
const PJ_PACOTE = (extra = {}) => JSON.stringify({ name: 'lib', version: '1.2.3', ...extra });

function nomes(arquivos, foco = null) {
  const dir = criarProjeto(arquivos);
  const lista = listarArquivos(dir, DIRS_FORA_DO_INVENTARIO);
  const n = analisarNode({ dir, arquivos: lista, foco });
  return { dir, ...analisarNomesImportados({ dir, arquivos: lista, foco, pacotesImportados: n.pacotesImportados }) };
}
const suspeitas = (r) => r.achados.filter((a) => a.nivel === 'suspeita');
const nomesSuspeitos = (r) => suspeitas(r).map((a) => a.nome).sort();

test('lerExportacoes: ESM, tipos e CommonJS lidos por inteiro; o resto é indecidível, nunca lista parcial tomada como completa', () => {
  const dts = lerExportacoes(
    'export declare function a(): void;\nexport declare const b: string, c: number;\nexport interface D {}\nexport type E = 1;\nexport { f, g as h, type I } from "./x";\nexport default class J {}\nexport * as ns from "./y";\nexport enum K { A }\n',
    { ehDts: true },
  );
  assert.equal(dts.indecidivel, null);
  assert.deepEqual([...dts.nomes].sort(), ['D', 'E', 'I', 'K', 'a', 'b', 'c', 'default', 'f', 'h', 'ns']);
  assert.equal(lerExportacoes('declare const x: number;\nexport = x;\n', { ehDts: true }).indecidivel?.includes('export ='), true);
  assert.match(lerExportacoes("export * from 'outro';\n", { ehDts: true }).indecidivel, /reexporta tudo de outro módulo/);
  assert.deepEqual(lerExportacoes("export * from './sub';\n", { ehDts: true }).relativos, ['./sub']);
  const cjs = lerExportacoes('const a = 1;\nmodule.exports = { a, b: 2, c() {}, async d() {} };\nexports.e = 3;\n');
  assert.equal(cjs.indecidivel, null);
  assert.deepEqual([...cjs.nomes].sort(), ['a', 'b', 'c', 'd', 'e']);
  for (const texto of [
    'module.exports = require("./x");\n',
    'module.exports = fn;\n',
    'module.exports = { ...outro, a };\n',
    'module.exports = { [k]: 1 };\n',
    'for (const k of ks) exports[k] = 1;\n',
    'Object.defineProperty(exports, key, { value: 1 });\n',
    '__exportStar(require("./x"), exports);\n',
    'Object.assign(module.exports, { a: 1 });\n',
    '(function () { var x = 1; })();\n',
  ]) {
    assert.ok(lerExportacoes(texto).indecidivel, `indecidível: ${texto}`);
  }
  // O helper do tsc (__esModule) é o único defineProperty aceito.
  assert.equal(lerExportacoes('Object.defineProperty(exports, "__esModule", { value: true });\nexports.a = void 0;\nexports.a = 1;\n').indecidivel, null);
});

test('importacoesNomeadas lê nomes, alias, type e namespace, e ignora o que está em comentário ou texto', () => {
  const texto = [
    "import padrao, { a, b as c, type D, default as e } from 'pkg';",
    "import type { F } from 'tipos';",
    "import * as ns from 'outro';",
    "// import { falso } from 'comentario';",
    "const s = \"import { falso2 } from 'texto'\";",
    "export { g } from 'reexport';",
    'ns.fazer();',
    'padrao.metodo();',
  ].join('\n');
  const r = importacoesNomeadas(texto);
  const pkg = r.find((x) => x.spec === 'pkg');
  assert.deepEqual(pkg.nomes, [{ nome: 'a', soTipo: false }, { nome: 'b', soTipo: false }, { nome: 'D', soTipo: true }]);
  assert.equal(pkg.padrao, 'padrao');
  assert.deepEqual(pkg.usoDoPadrao, ['metodo']);
  assert.equal(r.find((x) => x.spec === 'tipos').nomes[0].soTipo, true);
  assert.equal(r.find((x) => x.spec === 'outro').namespace, 'ns');
  assert.deepEqual(r.find((x) => x.spec === 'outro').usoDoNamespace, ['fazer']);
  assert.equal(r.some((x) => /falso|comentario|texto/.test(x.spec)), false);
  assert.deepEqual(r.find((x) => x.spec === 'reexport').nomes.map((n) => n.nome), ['g']);
});

const LIB_TIPADA = {
  'package.json': PJ({ dependencies: { lib: '1.2.3' } }),
  'node_modules/lib/package.json': PJ_PACOTE({ main: 'index.js', types: 'index.d.ts' }),
  'node_modules/lib/index.js': 'module.exports = require("./dinamico");\n',
  'node_modules/lib/index.d.ts':
    "export declare function ok(): void;\nexport declare const cfg: string, outra: number;\nexport interface Foo { a: string }\nexport type Bar = string;\nexport { baz } from './sub';\nexport * from './sub';\n",
  'node_modules/lib/sub.d.ts': 'export declare function baz(): void;\nexport declare function viaStar(): void;\n',
};

test('TypeScript: nome que os tipos do pacote não exportam é suspeita, com a versão instalada e a lista consultada', () => {
  const r = nomes({
    ...LIB_TIPADA,
    'src/a.ts': "import { ok, cfg, outra, Foo, baz, viaStar, naoExiste } from 'lib';\nimport type { Bar } from 'lib';\nexport const x: [Foo | undefined, Bar | undefined] = [undefined, undefined];\nok(); baz(); viaStar(); void cfg; void outra; naoExiste();\n",
  });
  assert.deepEqual(nomesSuspeitos(r), ['naoExiste']);
  const a = suspeitas(r)[0];
  assert.equal(a.tipo, 'nome-inexistente-no-pacote');
  assert.equal(a.arquivo, 'src/a.ts');
  assert.equal(a.linha, 1);
  assert.equal(a.pacote, 'lib');
  assert.match(a.descricao, /versão instalada 1\.2\.3/);
  const evidencia = a.evidencia.join('\n');
  assert.match(evidencia, /lib@1\.2\.3/);
  assert.match(evidencia, /nomes exportados \(\d+\): .*viaStar/);
  assert.equal(r.resumo.nomesInexistentes, 1);
});

test('falso positivo: reexport relativo (export * from "./x") entra na lista; reexport de OUTRO pacote não decide nada (observação)', () => {
  const ok = nomes({ ...LIB_TIPADA, 'src/a.ts': "import { viaStar } from 'lib';\nviaStar();\n" });
  assert.equal(ok.achados.length, 0, JSON.stringify(ok.achados));
  const indecidivel = nomes({
    ...LIB_TIPADA,
    'node_modules/lib/index.d.ts': "export * from 'outro-pacote';\nexport declare function ok(): void;\n",
    'src/a.ts': "import { qualquerCoisa } from 'lib';\nqualquerCoisa();\n",
  });
  assert.deepEqual(suspeitas(indecidivel), []);
  const obs = indecidivel.achados.find((a) => a.tipo === 'nomes-importados-nao-verificados');
  assert.equal(obs.nivel, 'observacao');
  assert.match(obs.evidencia.join('\n'), /reexporta tudo de outro módulo/);
});

test('falso positivo: CommonJS com module.exports = { ... } (padrão e nomeado), e o helper __esModule do tsc', () => {
  const cjs = {
    'package.json': PJ({ dependencies: { cjs: '1.0.0', compilado: '1.0.0' } }),
    'node_modules/cjs/package.json': PJ_PACOTE({ name: 'cjs', main: 'index.js' }),
    'node_modules/cjs/index.js': 'const alfa = 1;\nmodule.exports = { alfa, beta: 2, gama() {} };\n',
    'node_modules/compilado/package.json': PJ_PACOTE({ name: 'compilado', main: 'index.js' }),
    'node_modules/compilado/index.js': '"use strict";\nObject.defineProperty(exports, "__esModule", { value: true });\nexports.um = void 0;\nconst um = () => 1;\nexports.um = um;\nexports.dois = 2;\n',
  };
  const bom = nomes({ ...cjs, 'src/a.js': "import cjs, { alfa, gama } from 'cjs';\nimport { um, dois } from 'compilado';\ncjs.beta(); alfa; gama; um; dois;\n" });
  assert.equal(bom.achados.length, 0, JSON.stringify(bom.achados));
  assert.ok(bom.resumo.nomesExistentes >= 5);
  const ruim = nomes({ ...cjs, 'src/a.js': "import cjs, { alfa, delta } from 'cjs';\nimport { tres } from 'compilado';\ncjs.zeta(); alfa; delta; tres;\n" });
  assert.deepEqual(nomesSuspeitos(ruim), ['delta', 'tres', 'zeta']);
});

test('falso positivo: pacote só com tipos em @types, com subcaminhos de "exports", import de tipo e namespace', () => {
  const tipos = nomes({
    'package.json': PJ({ dependencies: { x: '1.0.0', '@types/x': '1.0.0' } }),
    'node_modules/x/package.json': PJ_PACOTE({ name: 'x', main: 'index.js' }),
    'node_modules/x/index.js': 'module.exports = require("./dinamico");\n',
    'node_modules/@types/x/package.json': PJ_PACOTE({ name: '@types/x', types: 'index.d.ts' }),
    'node_modules/@types/x/index.d.ts': 'export function f(): void;\nexport interface Opcoes { a: number }\n',
    'src/a.ts': "import { f, type Opcoes } from 'x';\nimport type { Opcoes as O2 } from 'x';\nf(); export const o: [Opcoes?, O2?] = [];\n",
  });
  assert.equal(tipos.achados.length, 0, JSON.stringify(tipos.achados));
  const faltando = nomes({
    'package.json': PJ({ dependencies: { x: '1.0.0' } }),
    'node_modules/x/package.json': PJ_PACOTE({ name: 'x', main: 'index.js' }),
    'node_modules/x/index.js': 'module.exports = require("./dinamico");\n',
    'node_modules/@types/x/index.d.ts': 'export function f(): void;\n',
    'src/a.ts': "import { f, g } from 'x';\nf(); g();\n",
  });
  assert.deepEqual(nomesSuspeitos(faltando), ['g']);

  const sub = {
    'package.json': PJ({ dependencies: { lib: '1.2.3' } }),
    'node_modules/lib/package.json': PJ_PACOTE({ exports: { '.': { types: './index.d.ts', import: './index.js' }, './sub': { types: './sub.d.ts', import: './sub.js' }, './dados/*': './dados/*.js' } }),
    'node_modules/lib/index.js': 'export const raiz = 1;\n',
    'node_modules/lib/index.d.ts': 'export declare const raiz: number;\n',
    'node_modules/lib/sub.js': 'export const filha = 1;\n',
    'node_modules/lib/sub.d.ts': 'export declare const filha: number;\n',
  };
  const ok = nomes({ ...sub, 'src/a.ts': "import { raiz } from 'lib';\nimport { filha } from 'lib/sub';\nvoid raiz; void filha;\n" });
  assert.equal(ok.achados.length, 0, JSON.stringify(ok.achados));
  const ruim = nomes({ ...sub, 'src/a.ts': "import { filha } from 'lib';\nimport { raiz } from 'lib/sub';\nvoid raiz; void filha;\n" });
  assert.deepEqual(nomesSuspeitos(ruim), ['filha', 'raiz'], 'cada subcaminho tem a sua própria lista');
  const naoExportado = nomes({ ...sub, 'src/a.ts': "import { algo } from 'lib/interno';\nvoid algo;\n" });
  assert.deepEqual(suspeitas(naoExportado), [], 'subcaminho fora de "exports" não decide nada');
  assert.ok(naoExportado.achados.some((a) => a.tipo === 'nomes-importados-nao-verificados'));
  const padrao = nomes({ ...sub, 'src/a.ts': "import { um } from 'lib/dados/um';\nvoid um;\n" });
  assert.deepEqual(suspeitas(padrao), [], 'subcaminho por padrão com "*" cujo arquivo nem existe não vira suspeita');

  const ns = {
    ...LIB_TIPADA,
    'src/a.ts': "import * as p from 'lib';\np.ok();\np.nope();\n",
  };
  assert.deepEqual(nomesSuspeitos(nomes(ns)), ['nope']);
  const sombreado = nomes({ ...LIB_TIPADA, 'src/a.ts': "import * as p from 'lib';\nexport function f(p) { return p.nope(); }\np.ok();\n" });
  assert.deepEqual(suspeitas(sombreado), [], 'um uso do namespace que não é só "p.algo" desliga a conferência');
  const passado = nomes({ ...LIB_TIPADA, 'src/a.ts': "import * as p from 'lib';\nconsole.log(p, p.nope());\n" });
  assert.deepEqual(suspeitas(passado), []);
});

test('falso positivo: tipos que o motor não consegue ler por inteiro (export =), JavaScript empacotado e import de tipo sem tipos', () => {
  const exportIgual = nomes({
    ...LIB_TIPADA,
    'node_modules/lib/index.d.ts': 'declare function lib(): void;\ndeclare namespace lib { function extra(): void }\nexport = lib;\n',
    'src/a.ts': "import { extra, qualquer } from 'lib';\nimport type { Tipo } from 'lib';\nvoid extra; void qualquer;\nexport const t: Tipo | undefined = undefined;\n",
  });
  assert.deepEqual(suspeitas(exportIgual), []);
  assert.match(exportIgual.achados.find((a) => a.tipo === 'nomes-importados-nao-verificados').evidencia.join('\n'), /export =/);

  const empacotado = nomes({
    'package.json': PJ({ dependencies: { emp: '1.0.0' } }),
    'node_modules/emp/package.json': PJ_PACOTE({ name: 'emp', main: 'dist.js' }),
    'node_modules/emp/dist.js': '(function(g){var f=function(){};Object.keys(f).forEach(function(k){g[k]=f[k]});})(typeof self!=="undefined"?self:this);\n',
    'src/a.js': "import { ninguem } from 'emp';\nninguem();\n",
  });
  assert.deepEqual(suspeitas(empacotado), []);

  const semTiposSoTipo = nomes({
    'package.json': PJ({ dependencies: { emp: '1.0.0' } }),
    'node_modules/emp/package.json': PJ_PACOTE({ name: 'emp', main: 'dist.js' }),
    'node_modules/emp/dist.js': 'exports.real = 1;\n',
    'src/a.ts': "import type { SoTipo } from 'emp';\nexport const x: SoTipo | undefined = undefined;\n",
  });
  assert.deepEqual(suspeitas(semTiposSoTipo), [], 'nome importado só como tipo, em pacote sem tipos, não é conferido no JavaScript');
});

test('falha de medição nunca vira suspeita: pacote não instalado, não declarado, package.json ilegível, entrada ausente', () => {
  const semInstalar = nomes({ 'package.json': PJ({ dependencies: { lib: '1.0.0' } }), 'src/a.ts': "import { x } from 'lib';\nvoid x;\n" });
  assert.equal(semInstalar.achados.length, 0);
  const naoDeclarado = nomes({ ...LIB_TIPADA, 'package.json': PJ(), 'src/a.ts': "import { naoExiste } from 'lib';\nvoid naoExiste;\n" });
  assert.deepEqual(suspeitas(naoDeclarado), [], 'quem trata pacote não declarado é a regra de dependências, não esta');
  const ilegivel = nomes({ ...LIB_TIPADA, 'node_modules/lib/package.json': '{ não é json', 'src/a.ts': "import { naoExiste } from 'lib';\nvoid naoExiste;\n" });
  assert.deepEqual(suspeitas(ilegivel), []);
  const { ['node_modules/lib/index.d.ts']: _semTipos, ...pacoteSemTipos } = LIB_TIPADA;
  const semEntrada = nomes({ ...pacoteSemTipos, 'src/a.ts': "import { naoExiste } from 'lib';\nvoid naoExiste;\n" });
  assert.deepEqual(suspeitas(semEntrada), []);
  const ligacao = nomes({
    'package.json': PJ({ dependencies: { lib: 'file:../lib' } }),
    'node_modules/lib/package.json': PJ_PACOTE({ types: 'index.d.ts' }),
    'node_modules/lib/index.d.ts': 'export declare const a: number;\n',
    'src/a.ts': "import { b } from 'lib';\nvoid b;\n",
  });
  assert.deepEqual(suspeitas(ligacao), [], 'pacote ligado por file: é código local, não pacote do registro');
});

test('com --base, só os arquivos alterados têm os nomes conferidos', () => {
  const todos = { ...LIB_TIPADA, 'src/a.ts': "import { n1 } from 'lib';\nvoid n1;\n", 'src/b.ts': "import { n2 } from 'lib';\nvoid n2;\n" };
  assert.deepEqual(nomesSuspeitos(nomes(todos)), ['n1', 'n2']);
  assert.deepEqual(nomesSuspeitos(nomes(todos, new Set(['src/b.ts']))), ['n2']);
});

test('decisão: nome inexistente é suspeita e deixa inconclusivo; observação de nome não conferido nunca muda a decisão', () => {
  const base = {
    investigacao: { totais: { arquivosDeTeste: 1, testesIgnorados: 0 }, ecossistemas: ['node'], reconhecidosPeloNome: [] },
    ecossistemas: null,
    execucao: { codigo: 0, testesExecutados: 1 },
    comandoUsado: 'npm test',
    provaDesligada: false,
    prova: {
      executada: true,
      mutantes: [{ resultado: 'detectado', arquivo: 'src/a.js' }],
      sentinela: { passou: true },
      baseFinal: { passou: true },
      orcamento: { reduzido: false, utilizados: 1, candidatos: 1, padrao: 10 },
      escopo: { regra: 'pastas-de-codigo-fonte', observacao: null },
    },
    comparacao: { ok: true, suspeitas: [] },
    base: 'HEAD',
    origemDoOrcamento: 'padrão do motor',
  };
  const achado = (nivel, tipo) => ({ nivel, tipo, arquivo: 'a.ts', linha: 1, descricao: 'd', evidencia: [] });
  const ind = (...achados) => ({ achados, suspeitas: achados.filter((a) => a.nivel === 'suspeita').length, observacoes: achados.filter((a) => a.nivel !== 'suspeita').length, criterios: { total: 0, resultados: [] }, gerador: null });
  assert.equal(decidir({ ...base, independentes: ind() }).decisao, 'aprovado');
  const com = decidir({ ...base, independentes: ind(achado('suspeita', 'nome-inexistente-no-pacote')) });
  assert.equal(com.decisao, 'inconclusivo');
  assert.match(com.motivos.join('\n'), /nome-inexistente-no-pacote/);
  assert.equal(decidir({ ...base, independentes: ind(achado('observacao', 'nomes-importados-nao-verificados'), achado('observacao', 'pacote-nao-carregado')) }).decisao, 'aprovado');
});

// ---------------------------------------------------------------------------------------------
// --carregar-dependencias

test('comando de carregamento: só especificadores seguros; a saída é lida sem confiar em nada além da marca', () => {
  assert.match(comandoDeCarregamentoNode('lodash/fp'), /^node -e "/);
  assert.equal(comandoDeCarregamentoNode('pkg"; rm -rf /'), null);
  assert.equal(comandoDeCarregamentoNode("pkg') && echo x ('"), null);
  assert.equal(comandoDeCarregamentoNode('../fora'), null);
  assert.equal(comandoDeCarregamentoNode(''), null);
  assert.equal(comandoDeCarregamentoNode('a b'), null);
  assert.equal(comandoDeCarregamentoNode('pkg\nvale'), null);

  assert.deepEqual([...lerCarregamentoNode({ codigo: 0, saida: 'ruído\nCONTRAPROVA_NOMES 1 a b c\n' }).nomes], ['a', 'b', 'c']);
  for (const r of [
    { codigo: 0, saida: 'CONTRAPROVA_NOMES 0 \n' },
    { codigo: 0, saida: 'sem marca\n' },
    { codigo: 1, saida: 'CONTRAPROVA_NOMES 1 a\n' },
    { codigo: 0, tempoEsgotado: true, saida: 'CONTRAPROVA_NOMES 1 a\n' },
    { codigo: null, erroDeExecucao: 'x', saida: '' },
    null,
  ]) assert.equal(lerCarregamentoNode(r).ok, false, JSON.stringify(r));
});

test('achadosDoCarregamento: nome fora das chaves é suspeita; pacote que não carregou é só observação', () => {
  const pend = { spec: 'dyn', pacote: 'dyn', versao: '2.0.0', nomes: new Set(['a', 'c']), usos: [{ rel: 'src/a.js', linha: 3 }] };
  const a = achadosDoCarregamento(pend, { ok: true, nomes: new Set(['a', 'b']) }, 'e7');
  assert.deepEqual(a.map((x) => [x.nivel, x.nome]), [['suspeita', 'c']]);
  assert.match(a[0].evidencia.join('\n'), /execução e7/);
  const falhou = achadosDoCarregamento(pend, { ok: false, motivo: 'código 1' });
  assert.deepEqual(falhou.map((x) => x.nivel), ['observacao']);
});

const PROJETO_DINAMICO = {
  'package.json': PJ({ scripts: { test: 'node --test' }, dependencies: { dyn: '2.0.0' } }),
  'node_modules/dyn/package.json': PJ_PACOTE({ name: 'dyn', version: '2.0.0', main: 'index.js' }),
  'node_modules/dyn/index.js': "const o = {};\nfor (const k of ['a', 'b']) o[k] = () => k;\nrequire('node:fs').writeFileSync('carregado.txt', 'sim');\nmodule.exports = o;\n",
  'src/a.js': "import { a, c } from 'dyn';\nexport const r = [a, c];\n",
};

test('sem --carregar-dependencias nenhum código do pacote roda; com ela o pacote é carregado de verdade e o nome ausente vira suspeita', () => {
  const dir = criarProjeto(PROJETO_DINAMICO);
  const sem = cliJson(['verificar', dir, '--sem-base', '--sem-prova']);
  assert.equal(fs.existsSync(path.join(dir, 'carregado.txt')), false, 'sem a opção o pacote não é executado pelo motor');
  const achadosSem = sem.json.independentes.achados;
  assert.equal(achadosSem.some((a) => a.tipo === 'nome-inexistente-no-pacote'), false);
  assert.ok(achadosSem.some((a) => a.tipo === 'nomes-importados-nao-verificados' && a.nivel === 'observacao'), JSON.stringify(achadosSem));
  assert.equal(sem.json.independentes.dependencias.nomesImportados.carregarDependencias, false);

  const dir2 = criarProjeto(PROJETO_DINAMICO);
  const com = cliJson(['verificar', dir2, '--sem-base', '--sem-prova', '--carregar-dependencias']);
  assert.equal(com.json.opcoes.carregarDependencias, true);
  const nomesAusentes = com.json.independentes.achados.filter((a) => a.tipo === 'nome-inexistente-no-pacote').map((a) => a.nome);
  assert.deepEqual(nomesAusentes, ['c'], com.stdout + com.stderr);
  assert.equal(com.json.independentes.dependencias.nomesImportados.node.carregados, 1);
  assert.ok(com.json.execucoes.some((e) => e.tipo === 'carregar-dependencia'), 'o carregamento passa pelo executor e fica no registro');
  assert.equal(com.json.decisao, 'inconclusivo');
  assert.match(com.json.motivos.join('\n'), /nome-inexistente-no-pacote/);
});

test('--carregar-dependencias: pacote que não carrega não vira suspeita, e a opção só vale no "verificar"', () => {
  const dir = criarProjeto({ ...PROJETO_DINAMICO, 'node_modules/dyn/index.js': 'throw new Error("quebrado ao carregar");\n' });
  const r = cliJson(['verificar', dir, '--sem-base', '--sem-prova', '--carregar-dependencias']);
  const achados = r.json.independentes.achados;
  assert.equal(achados.some((a) => a.nivel === 'suspeita' && a.tipo === 'nome-inexistente-no-pacote'), false, JSON.stringify(achados));
  assert.ok(achados.some((a) => a.tipo === 'pacote-nao-carregado' && a.nivel === 'observacao'));
  assert.equal(r.json.independentes.dependencias.nomesImportados.node.naoCarregados, 1);
  const uso = cliJson(['investigar', dir, '--carregar-dependencias']);
  assert.equal(uso.codigo, 3);
  assert.match(uso.stderr, /--carregar-dependencias só vale no comando "verificar"/);
});

test('Python: o comando de importação só aceita nomes seguros e a resposta é lida pela marca', () => {
  assert.match(comandoDeCarregamentoPython('pkg.sub', ['a', 'b']), /^python -I -c "/);
  assert.equal(comandoDeCarregamentoPython('pkg"; x', ['a']), null);
  assert.equal(comandoDeCarregamentoPython('pkg', ["a'); import os; ('"]), null);
  assert.equal(comandoDeCarregamentoPython('pkg', []), null);
  assert.equal(comandoDeCarregamentoPython('1pkg', ['a']), null);
  assert.deepEqual(lerCarregamentoPython({ codigo: 0, saida: 'CONTRAPROVA_FALTAM x y\n' }), { ok: true, faltam: ['x', 'y'] });
  assert.deepEqual(lerCarregamentoPython({ codigo: 0, saida: 'CONTRAPROVA_FALTAM \n' }), { ok: true, faltam: [] });
  for (const r of [{ codigo: 1, saida: 'Traceback' }, { codigo: 0, saida: 'nada\n' }, { codigo: 0, tempoEsgotado: true, saida: '' }, null]) assert.equal(lerCarregamentoPython(r).ok, false);

  const pend = { modulo: 'pkg', nomes: new Set(['a', 'b']), usos: [{ rel: 'm.py', linha: 1 }], distribuicoes: ['Pkg-Dist'] };
  assert.deepEqual(achadosDoCarregamentoPython(pend, { ok: true, faltam: ['b'] }).map((x) => [x.nivel, x.nome]), [['suspeita', 'b']]);
  assert.deepEqual(achadosDoCarregamentoPython(pend, { ok: true, faltam: [] }), []);
  assert.deepEqual(achadosDoCarregamentoPython(pend, { ok: false, motivo: 'código 1' }).map((x) => x.nivel), ['observacao']);
});

test('Python: só entram módulos de terceiros instalados e declarados; biblioteca padrão, módulos locais e import relativo ficam de fora', () => {
  const consulta = { stdlib: new Set(['os', 'json']), distribuicoes: new Map([['yaml', ['PyYAML']], ['outro', ['Outro']]]) };
  const imp = (modulo, nomes, nivel = 0, linha = 1) => ({ rel: 'm.py', imp: { nivel, modulo, nomes, linha } });
  const r = pendentesDePython({
    imports: [imp('yaml', ['safe_load', 'nome_inventado']), imp('os', ['path']), imp('outro', ['x']), imp('local', ['y']), imp('yaml', ['*']), imp('', ['z'], 1), imp('naoinstalado', ['w'])],
    declarados: new Set(['pyyaml']),
    consulta,
    resolverLocal: (_rel, i) => ({ local: i.modulo === 'local' }),
  });
  assert.deepEqual(r.map((x) => [x.modulo, [...x.nomes].sort()]), [['yaml', ['nome_inventado', 'safe_load']]]);
});

test('Python (com python): importar de verdade separa o que existe do que não existe, inclusive submódulo', { skip: !pythonExiste() }, () => {
  const rodar = (modulo, nomesPedidos) => {
    const comando = comandoDeCarregamentoPython(modulo, nomesPedidos);
    const r = spawnSync(comando, { shell: true, encoding: 'utf8', windowsHide: true });
    return lerCarregamentoPython({ codigo: r.status, saida: r.stdout ?? '' });
  };
  assert.deepEqual(rodar('json', ['dumps', 'loads', 'nao_existe_mesmo']), { ok: true, faltam: ['nao_existe_mesmo'] });
  assert.deepEqual(rodar('os', ['path', 'getcwd']), { ok: true, faltam: [] });
  assert.deepEqual(rodar('xml', ['dom', 'invencao']), { ok: true, faltam: ['invencao'] }, 'submódulo conta como nome');
  assert.equal(rodar('modulo_que_nao_existe_xyz', ['a']).ok, false, 'módulo que não importa é indecidível, não suspeita');
});
