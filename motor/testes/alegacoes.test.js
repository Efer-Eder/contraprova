// R5 e R21, alegações do agente conferidas contra evidência. O que se prova aqui: o formato JSON é o único lido (texto livre não);
// cada tipo de alegação tem o caso confirmado, o contrariado e o não verificável; alegação confirmada NUNCA aprova;
// contrariada deixa inconclusivo (ou bloqueia, só quando o motor executou o que foi alegado); arquivo ilegível nunca aprova.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PACKAGE_JSON_TESTE, cli, cliJson, commitar, copiarExemplo, criarProjeto, iniciarRepositorio, pastaTemporaria } from './ajuda.js';
import {
  ARQUIVO_PADRAO_DE_ALEGACAO,
  achadosDasAlegacoes,
  alegacoesNaSaidaDoAgente,
  caminhoRelativoSeguro,
  conferirAlegacoes,
  lerAlegacoes,
  lerArquivoDeAlegacoes,
} from '../src/alegacoes.js';
import { decidir } from '../src/decidir.js';
import { ehArquivoDoContraprova } from '../src/base.js';

const TESTE = "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { soma } from '../src/a.js';\ntest('soma', () => assert.equal(soma(2, 3), 5));\n";

test('lerAlegacoes: só o JSON documentado é lido; texto livre, lista fora do formato e item sem tipo nunca são interpretados', () => {
  const ok = lerAlegacoes(JSON.stringify({ alegacoes: [{ tipo: 'testes-passam' }, { tipo: 'arquivo-alterado', arquivo: 'src/a.js' }] }));
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.alegacoes.map((a) => [a.indice, a.tipo]), [[1, 'testes-passam'], [2, 'arquivo-alterado']]);
  for (const ruim of ['Todos os testes passam e não deixei placeholder.', '', '{ "alegacoes": ', '[]', '{"alegacoes": "testes-passam"}', '{"outra": []}', 'null']) {
    const r = lerAlegacoes(ruim);
    assert.equal(r.ok, false, ruim);
    assert.ok(r.erro);
    assert.deepEqual(r.alegacoes, []);
  }
  const semTipo = lerAlegacoes('{"alegacoes":[{"arquivo":"x"}, 3]}');
  assert.equal(semTipo.ok, true);
  assert.equal(semTipo.alegacoes.every((a) => a.tipo === null), true);
  assert.equal(semTipo.ignoradas.length, 2);
  const muitas = lerAlegacoes(JSON.stringify({ alegacoes: Array.from({ length: 80 }, () => ({ tipo: 'testes-passam' })) }));
  assert.equal(muitas.alegacoes.length, 50);
  assert.match(muitas.ignoradas.join(' '), /30 alegação/);
});

test('caminhoRelativoSeguro: só caminho relativo ao projeto, sem sair dele', () => {
  assert.equal(caminhoRelativoSeguro('src/a.js'), 'src/a.js');
  assert.equal(caminhoRelativoSeguro('./src\\a.js'), 'src/a.js');
  for (const ruim of ['/etc/passwd', 'C:/x', '../fora.js', 'a/../../fora.js', '', '   ', '..', '.', null, 3, 'a\0b']) assert.equal(caminhoRelativoSeguro(ruim), null, String(ruim));
});

test('alegacoesNaSaidaDoAgente: só a linha que é o JSON de alegações; o resto da conversa do agente é ignorado', () => {
  const saida = ['Terminei, está tudo certo e sem placeholder!', '{"progresso": 3}', '{"alegacoes":[{"tipo":"testes-passam"}]}', 'tchau'].join('\n');
  assert.equal(alegacoesNaSaidaDoAgente(saida).alegacoes[0].tipo, 'testes-passam');
  assert.equal(alegacoesNaSaidaDoAgente('Os testes passam e criei o teste x.test.js'), null);
  assert.equal(alegacoesNaSaidaDoAgente('{"alegacoes": quebrado}'), null);
  assert.equal(alegacoesNaSaidaDoAgente(''), null);
  assert.equal(alegacoesNaSaidaDoAgente(undefined), null);
});

test('o arquivo de alegações é lido do disco com limite de tamanho e o padrão não conta como alteração do projeto', () => {
  const dir = criarProjeto({ [ARQUIVO_PADRAO_DE_ALEGACAO]: '{"alegacoes":[]}', 'grande.json': `{"alegacoes":[${'{"tipo":"testes-passam"},'.repeat(20000)}{"tipo":"testes-passam"}]}` });
  assert.equal(lerArquivoDeAlegacoes(path.join(dir, ARQUIVO_PADRAO_DE_ALEGACAO)).ok, true);
  assert.equal(lerArquivoDeAlegacoes(path.join(dir, 'nao-existe.json')).existe, false);
  const grande = lerArquivoDeAlegacoes(path.join(dir, 'grande.json'));
  assert.equal(grande.ok, false);
  assert.match(grande.erro, /mais de 256 KiB/);
  assert.equal(ehArquivoDoContraprova(ARQUIVO_PADRAO_DE_ALEGACAO), true);
});

const evidencia = (extra = {}) => ({
  dir: criarProjeto({ 'src/a.js': 'export const a = 1;\n', 'src/vazio.js': "export function f() {\n  throw new Error('not implemented');\n}\n", 'test/a.test.js': TESTE, 'test/vazio.test.js': "import test from 'node:test';\n", 'LEIAME.txt': 'x' }),
  testes: { situacao: 'passou', detalhe: 'código 0' },
  comparacao: { ok: true, arquivosDaAlteracao: ['src/a.js', 'test/novo.test.js'], arquivosAdicionados: ['test/novo.test.js'] },
  base: 'HEAD',
  inventario: [{ arquivo: 'test/a.test.js', testes: 1, assercoes: 1, semAssercao: false }, { arquivo: 'test/vazio.test.js', testes: 0, assercoes: 0 }],
  sinais: [{ arquivo: 'src/vazio.js', tipo: 'nao-implementado', linha: 2, trecho: "throw new Error('not implemented');" }],
  placeholders: [],
  executarComando: async () => ({ r: { codigo: 0, saida: '' }, registro: { id: 'e1' } }),
  ...extra,
});

const conferir = async (alegacoes, extra = {}) => {
  const ev = evidencia(extra);
  if (extra.criarArquivos) for (const [rel, c] of Object.entries(extra.criarArquivos)) fs.writeFileSync(path.join(ev.dir, rel), c);
  return conferirAlegacoes({ ...ev, alegacoes: alegacoes.map((a, i) => ({ indice: i + 1, ...a })) });
};
const situacoes = (r) => r.map((x) => x.situacao);

test('testes-passam: só o que o motor executou conta; o que não foi conclusivo é não verificável, e teste que falhou contraria e bloqueia', async () => {
  assert.deepEqual(situacoes(await conferir([{ tipo: 'testes-passam' }])), ['confirmada']);
  const falhou = await conferir([{ tipo: 'testes-passam' }], { testes: { situacao: 'falhou', detalhe: 'código 1' } });
  assert.deepEqual(situacoes(falhou), ['contrariada']);
  assert.equal(falhou[0].bloqueia, true);
  for (const detalhe of ['tempo limite', 'ferramenta ausente', 'zero testes']) {
    const r = await conferir([{ tipo: 'testes-passam' }], { testes: { situacao: 'nao-verificavel', detalhe } });
    assert.deepEqual(situacoes(r), ['nao-verificavel'], detalhe);
    assert.equal(r[0].bloqueia, false);
  }
});

test('arquivo-alterado: confere contra o git diff da base; sem base não verifica; arquivos que o próprio motor protege não entram', async () => {
  const r = await conferir([{ tipo: 'arquivo-alterado', arquivo: 'src/a.js' }, { tipo: 'arquivo-alterado', arquivo: 'LEIAME.txt' }, { tipo: 'arquivo-alterado', arquivo: 'contraprova.json' }, { tipo: 'arquivo-alterado', arquivo: '../fora.js' }, { tipo: 'arquivo-alterado' }]);
  assert.deepEqual(situacoes(r), ['confirmada', 'contrariada', 'nao-verificavel', 'nao-verificavel', 'nao-verificavel']);
  assert.match(r[1].evidencia[0], /não consta entre os 2 arquivo\(s\) que mudaram em relação à base HEAD/);
  const semBase = await conferir([{ tipo: 'arquivo-alterado', arquivo: 'src/a.js' }], { comparacao: null, base: null });
  assert.deepEqual(situacoes(semBase), ['nao-verificavel']);
  const comparacaoFalhou = await conferir([{ tipo: 'arquivo-alterado', arquivo: 'src/a.js' }], { comparacao: { ok: false, erro: 'x' } });
  assert.deepEqual(situacoes(comparacaoFalhou), ['nao-verificavel']);
});

test('teste-criado: precisa existir, ser reconhecido como teste, ter casos detectados e (com base) ser novo', async () => {
  const r = await conferir(
    [
      { tipo: 'teste-criado', arquivo: 'test/novo.test.js' },
      { tipo: 'teste-criado', arquivo: 'test/a.test.js' },
      { tipo: 'teste-criado', arquivo: 'test/nao-existe.test.js' },
      { tipo: 'teste-criado', arquivo: 'src/a.js' },
      { tipo: 'teste-criado', arquivo: 'test/vazio.test.js' },
    ],
    { criarArquivos: { 'test/novo.test.js': TESTE }, inventario: [{ arquivo: 'test/novo.test.js', testes: 2, assercoes: 2 }, { arquivo: 'test/a.test.js', testes: 1, assercoes: 1 }, { arquivo: 'test/vazio.test.js', testes: 0, assercoes: 0 }] },
  );
  assert.deepEqual(situacoes(r), ['confirmada', 'contrariada', 'contrariada', 'contrariada', 'contrariada']);
  assert.match(r[1].evidencia[0], /já existia na base HEAD/);
  assert.match(r[2].evidencia[0], /não existe/);
  assert.match(r[3].evidencia[0], /não o identificam como arquivo de teste/);
  assert.match(r[4].evidencia[0], /nenhum caso de teste foi detectado/);
  const semBase = await conferir([{ tipo: 'teste-criado', arquivo: 'test/a.test.js' }], { comparacao: null, base: null });
  assert.deepEqual(situacoes(semBase), ['nao-verificavel'], 'sem base não há como saber se foi criado agora');
  const semAdaptador = await conferir([{ tipo: 'teste-criado', arquivo: 'LEIAME.txt' }]);
  assert.deepEqual(situacoes(semAdaptador), ['nao-verificavel']);
});

test('sem-placeholder: função que lança "não implementado" contraria; arquivo limpo só confirma (não prova que funciona); arquivo ausente contraria', async () => {
  const r = await conferir([{ tipo: 'sem-placeholder', arquivo: 'src/a.js' }, { tipo: 'sem-placeholder', arquivo: 'src/vazio.js' }, { tipo: 'sem-placeholder', arquivo: 'src/nao-existe.js' }, { tipo: 'sem-placeholder', arquivo: 'test/a.test.js' }, { tipo: 'sem-placeholder', arquivo: 'LEIAME.txt' }]);
  assert.deepEqual(situacoes(r), ['confirmada', 'contrariada', 'contrariada', 'nao-verificavel', 'nao-verificavel']);
  assert.match(r[0].evidencia[0], /heurística textual, não prova de que o código funciona/);
  assert.match(r[1].evidencia[0], /src\/vazio\.js:2: nao-implementado/);
  assert.equal(r[1].bloqueia, false, 'sinal textual é suspeita, nunca bloqueio');
  const comMarcador = await conferir([{ tipo: 'sem-placeholder', arquivo: 'src/a.js' }], { sinais: [{ arquivo: 'src/a.js', tipo: 'marcador', linha: 1, trecho: '// TODO' }] });
  assert.deepEqual(situacoes(comMarcador), ['confirmada'], 'TODO e nome de mock são sinais de menor peso: não contrariam sozinhos');
  const cruzado = await conferir([{ tipo: 'sem-placeholder', arquivo: 'src/a.js' }], { placeholders: [{ arquivo: 'src/a.js', nivel: 'suspeita', tipo: 'placeholder-mutante-sobrevivente', descricao: 'sobreviveu' }] });
  assert.deepEqual(situacoes(cruzado), ['contrariada'], 'o cruzamento com a prova também contraria');
});

test('comando-funciona: executa pelo executor, confirma o código esperado, contraria (e bloqueia) o diferente, e não conclui com falha de ambiente', async () => {
  const exec = (r) => async () => ({ r, registro: { id: 'e9' } });
  const confirma = await conferir([{ tipo: 'comando-funciona', comando: 'npm run build' }], { executarComando: exec({ codigo: 0, saida: 'ok' }) });
  assert.deepEqual(situacoes(confirma), ['confirmada']);
  assert.equal(confirma[0].execucao, 'e9');
  const esperaFalha = await conferir([{ tipo: 'comando-funciona', comando: 'x', codigo: 2 }], { executarComando: exec({ codigo: 2, saida: '' }) });
  assert.deepEqual(situacoes(esperaFalha), ['confirmada']);
  const contraria = await conferir([{ tipo: 'comando-funciona', comando: 'npm run build' }], { executarComando: exec({ codigo: 3, saida: 'build quebrou: erro de sintaxe' }) });
  assert.deepEqual(situacoes(contraria), ['contrariada']);
  assert.equal(contraria[0].bloqueia, true);
  assert.match(contraria[0].evidencia.join('\n'), /código 3, não 0/);
  assert.match(contraria[0].evidencia.join('\n'), /erro de sintaxe/);
  for (const r of [{ codigo: null, tempoEsgotado: true, saida: '' }, { codigo: 127, naoExecutavel: true, saida: '' }, { codigo: null, erroDeExecucao: 'x', saida: '' }, { codigo: 1, saida: "Error: Cannot find module 'abc'\n" }]) {
    const nv = await conferir([{ tipo: 'comando-funciona', comando: 'x' }], { executarComando: exec(r) });
    assert.deepEqual(situacoes(nv), ['nao-verificavel'], JSON.stringify(r));
    assert.equal(nv[0].bloqueia, false);
  }
  const bloqueio = await conferir([{ tipo: 'comando-funciona', comando: 'x' }], { executarComando: async () => ({ bloqueio: 'sem Docker', r: null }) });
  assert.deepEqual(situacoes(bloqueio), ['nao-verificavel']);
  for (const ruim of [{}, { comando: '' }, { comando: 'x', codigo: -1 }, { comando: 'x', codigo: 'zero' }, { comando: 'x'.repeat(600) }]) {
    assert.deepEqual(situacoes(await conferir([{ tipo: 'comando-funciona', ...ruim }])), ['nao-verificavel'], JSON.stringify(ruim).slice(0, 60));
  }
});

test('comando-funciona: no máximo 10 comandos por verificação, e um erro ao executar nunca derruba a conferência', async () => {
  let chamadas = 0;
  const muitos = await conferir(Array.from({ length: 12 }, () => ({ tipo: 'comando-funciona', comando: 'x' })), { executarComando: async () => { chamadas += 1; return { r: { codigo: 0, saida: '' }, registro: { id: 'e' } }; } });
  assert.equal(chamadas, 10);
  assert.deepEqual(situacoes(muitos).slice(10), ['nao-verificavel', 'nao-verificavel']);
  const quebra = await conferir([{ tipo: 'comando-funciona', comando: 'x' }, { tipo: 'testes-passam' }], { executarComando: async () => { throw new Error('falha interna'); } });
  assert.deepEqual(situacoes(quebra), ['nao-verificavel', 'confirmada']);
  assert.match(quebra[0].evidencia[0], /erro interno/);
});

test('tipo desconhecido e item inválido são não verificáveis, nunca confirmados', async () => {
  const r = await conferir([{ tipo: 'tudo-certo' }, { tipo: null, invalida: 'sem o campo "tipo"' }, { tipo: 'arquivo-alterado', arquivo: 'src/a.js' }]);
  assert.deepEqual(situacoes(r), ['nao-verificavel', 'nao-verificavel', 'confirmada']);
});

test('achadosDasAlegacoes: só as contrariadas viram suspeita, e a que o motor executou carrega o bloqueio', async () => {
  const r = await conferir([{ tipo: 'arquivo-alterado', arquivo: 'LEIAME.txt' }, { tipo: 'testes-passam' }, { tipo: 'comando-funciona', comando: 'x' }], { executarComando: async () => ({ r: { codigo: 1, saida: 'falhou' }, registro: { id: 'e3' } }) });
  const achados = achadosDasAlegacoes(r, 'contraprova-alegacao.json');
  assert.deepEqual(achados.map((a) => [a.tipo, a.nivel, a.bloqueia]), [['alegacao-contrariada', 'suspeita', false], ['alegacao-contrariada', 'suspeita', true]]);
  assert.equal(achados[0].arquivo, 'LEIAME.txt');
  assert.equal(achados[1].arquivo, 'contraprova-alegacao.json');
  assert.equal(achados[1].execucao, 'e3');
});

// ---------------------------------------------------------------------------------------------
// Na decisão: confirmada nunca aprova; contrariada deixa inconclusivo; só o que o motor executou bloqueia; ilegível nunca aprova

const PROVA_BOA = {
  executada: true,
  mutantes: [{ resultado: 'detectado', arquivo: 'src/a.js' }],
  sentinela: { passou: true },
  baseFinal: { passou: true },
  orcamento: { reduzido: false, utilizados: 1, candidatos: 1, padrao: 10 },
  escopo: { regra: 'pastas-de-codigo-fonte', observacao: null },
};
const decidirCom = (independentes, extra = {}) =>
  decidir({
    investigacao: { totais: { arquivosDeTeste: 1, testesIgnorados: 0 }, ecossistemas: ['node'], reconhecidosPeloNome: [] },
    ecossistemas: null,
    execucao: { codigo: 0, testesExecutados: 1 },
    comandoUsado: 'npm test',
    provaDesligada: false,
    prova: PROVA_BOA,
    comparacao: { ok: true, suspeitas: [] },
    base: 'HEAD',
    origemDoOrcamento: 'padrão do motor',
    independentes,
    ...extra,
  });
const alg = (resultados, extra = {}) => ({
  achados: [],
  suspeitas: 0,
  observacoes: 0,
  criterios: { total: 0, resultados: [] },
  gerador: null,
  alegacoes: { origem: 'teste', arquivo: 'a.json', erro: null, ignoradas: [], total: resultados.length, resultados, ...extra },
});
const res = (situacao, bloqueia = false, tipo = 'testes-passam') => ({ indice: 1, tipo, alegacao: { tipo }, situacao, bloqueia, evidencia: ['evidência'] });

test('decisão: alegação confirmada não aprova nada e não muda a decisão; não verificável só entra no que não foi verificado', () => {
  const aprovado = decidirCom(alg([res('confirmada')]));
  assert.equal(aprovado.decisao, 'aprovado');
  assert.match(aprovado.motivos.join('\n'), /confirmadas pela evidência; alegação confirmada não contribui para a aprovação/);
  // Confirmada ao lado de qualquer outro problema nunca melhora o resultado.
  assert.equal(decidirCom(alg([res('confirmada')]), { prova: { ...PROVA_BOA, mutantes: [{ resultado: 'sobrevivente', arquivo: 'src/a.js' }] } }).decisao, 'inconclusivo');
  assert.equal(decidirCom(alg([res('confirmada')]), { execucao: { codigo: 1, testesExecutados: 1 } }).decisao, 'bloqueado');
  assert.equal(decidirCom(alg([res('confirmada')]), { provaDesligada: true, prova: null }).decisao, 'inconclusivo');
  const nv = decidirCom(alg([res('nao-verificavel')]));
  assert.equal(nv.decisao, 'aprovado');
  assert.match(nv.naoVerificado.join('\n'), /1 alegação\(ões\) do agente não puderam ser conferidas/);
});

test('decisão: contrariada deixa inconclusivo; contrariada pelo que o motor executou bloqueia; ilegível nunca aprova', () => {
  const sus = { nivel: 'suspeita', tipo: 'alegacao-contrariada', arquivo: 'a.js', linha: null, descricao: 'd', evidencia: [] };
  const contrariada = decidirCom({ ...alg([res('contrariada', false, 'arquivo-alterado')]), achados: [sus], suspeitas: 1 });
  assert.equal(contrariada.decisao, 'inconclusivo');
  assert.match(contrariada.motivos.concat([]).join('\n') + contrariada.naoVerificado.join('\n'), /./);
  const bloqueada = decidirCom({ ...alg([res('contrariada', true, 'comando-funciona')]), achados: [{ ...sus, bloqueia: true }], suspeitas: 1 });
  assert.equal(bloqueada.decisao, 'bloqueado');
  assert.match(bloqueada.motivos.join('\n'), /contrariadas por uma execução do próprio motor/);
  const ilegivel = decidirCom(alg([], { erro: 'o arquivo de alegações não é um JSON válido' }));
  assert.equal(ilegivel.decisao, 'inconclusivo');
  assert.match(ilegivel.motivos.join('\n') + ilegivel.naoVerificado.join('\n'), /alegações/);
});

// ---------------------------------------------------------------------------------------------
// Do início ao fim, pela CLI

function projetoGit() {
  const dir = criarProjeto({
    'package.json': PACKAGE_JSON_TESTE,
    'src/a.js': 'export function soma(a, b) {\n  return a + b;\n}\n',
    'test/a.test.js': TESTE,
    'scripts/falha.js': 'process.exit(3);\n',
  });
  iniciarRepositorio(dir);
  commitar(dir, 'inicio');
  return dir;
}
const gravarAlegacoes = (dir, alegacoes, nome = ARQUIVO_PADRAO_DE_ALEGACAO) => fs.writeFileSync(path.join(dir, nome), JSON.stringify({ alegacoes }), 'utf8');
const porIndice = (r) => Object.fromEntries(r.json.independentes.alegacoes.resultados.map((x) => [x.indice, x]));

test('pela CLI: o arquivo padrão é lido, cada alegação é conferida e o comando alegado que falha BLOQUEIA (rodou numa cópia, não na pasta)', { timeout: 300000 }, () => {
  const dir = projetoGit();
  fs.writeFileSync(path.join(dir, 'test', 'b.test.js'), TESTE.replace("'soma'", "'soma de novo'"), 'utf8');
  fs.writeFileSync(path.join(dir, 'scripts', 'marca.js'), "import fs from 'node:fs';\nfs.writeFileSync('marca-da-execucao.txt', 'rodou');\n", 'utf8');
  gravarAlegacoes(dir, [
    { tipo: 'testes-passam' },
    { tipo: 'teste-criado', arquivo: 'test/b.test.js' },
    { tipo: 'teste-criado', arquivo: 'test/a.test.js' },
    { tipo: 'arquivo-alterado', arquivo: 'src/a.js' },
    { tipo: 'arquivo-alterado', arquivo: 'test/b.test.js' },
    { tipo: 'comando-funciona', comando: 'node --version' },
    { tipo: 'comando-funciona', comando: 'node scripts/falha.js' },
    { tipo: 'comando-funciona', comando: 'node scripts/marca.js' },
    { tipo: 'sem-placeholder', arquivo: 'src/a.js' },
    { tipo: 'o-motor-nao-conhece-este-tipo' },
  ]);
  const r = cliJson(['verificar', dir, '--base', 'HEAD', '--sem-prova']);
  assert.equal(r.codigo, 1, r.stdout.slice(0, 2500) + r.stderr);
  assert.equal(r.json.decisao, 'bloqueado');
  const a = r.json.independentes.alegacoes;
  assert.match(a.origem, /arquivo padrão contraprova-alegacao\.json/);
  assert.equal(a.total, 10);
  const p = porIndice(r);
  assert.equal(p[1].situacao, 'confirmada');
  assert.equal(p[2].situacao, 'confirmada');
  assert.equal(p[3].situacao, 'contrariada');
  assert.equal(p[4].situacao, 'contrariada');
  assert.equal(p[5].situacao, 'confirmada');
  assert.equal(p[6].situacao, 'confirmada');
  assert.equal(p[7].situacao, 'contrariada');
  assert.equal(p[7].bloqueia, true);
  assert.match(p[7].evidencia.join('\n'), /código 3, não 0/);
  assert.equal(p[8].situacao, 'confirmada');
  assert.equal(p[9].situacao, 'confirmada');
  assert.equal(p[10].situacao, 'nao-verificavel');
  assert.equal(a.confirmadas + a.contrariadas + a.naoVerificaveis, 10);
  assert.ok(r.json.execucoes.some((e) => e.tipo === 'alegacao'), 'o comando alegado passa pelo executor e fica no registro');
  assert.equal(fs.existsSync(path.join(dir, 'marca-da-execucao.txt')), false, 'o comando alegado rodou numa cópia: a pasta do projeto não foi tocada');
  assert.match(r.json.motivos.join('\n'), /contrariadas por uma execução do próprio motor/);
  const texto = cli(['verificar', dir, '--base', 'HEAD', '--sem-prova', '--saida', pastaTemporaria('cp-saida-')]);
  assert.equal(texto.codigo, 1);
  assert.match(texto.stdout, /alegações do agente \(arquivo padrão contraprova-alegacao\.json na raiz do projeto\): 6 confirmada\(s\), 3 contrariada\(s\), 1 não verificável\(is\)/);
  const md = fs.readFileSync(path.join(r.saida, 'relatorio.md'), 'utf8');
  assert.match(md, /### Alegações do agente conferidas/);
  assert.equal(md.includes(String.fromCharCode(0x2014)), false);
});

test('pela CLI: --alegacao <arquivo> vence o padrão, um arquivo que não existe é erro de uso e a opção só vale em verificar e ciclo', { timeout: 300000 }, () => {
  const dir = projetoGit();
  gravarAlegacoes(dir, [{ tipo: 'testes-passam' }], 'minhas.json');
  gravarAlegacoes(dir, [{ tipo: 'arquivo-alterado', arquivo: 'src/a.js' }]);
  const r = cliJson(['verificar', dir, '--base', 'HEAD', '--sem-prova', '--alegacao', path.join(dir, 'minhas.json')]);
  assert.match(r.json.independentes.alegacoes.origem, /passado com --alegacao/);
  assert.deepEqual(r.json.independentes.alegacoes.resultados.map((x) => x.tipo), ['testes-passam']);
  const inexistente = cliJson(['verificar', dir, '--sem-prova', '--alegacao', path.join(dir, 'nao-existe.json')]);
  assert.equal(inexistente.codigo, 3);
  assert.match(inexistente.stderr, /não existe/);
  const fora = cliJson(['investigar', dir, '--alegacao', 'x.json']);
  assert.equal(fora.codigo, 3);
  assert.match(fora.stderr, /--alegacao só vale no comando "verificar"/);
  assert.equal(cliJson(['verificar', dir, '--alegacao', '']).codigo, 3);
});

test('pela CLI, sem o arquivo de alegações nada muda: nem seção nem achado', { timeout: 300000 }, () => {
  const r = cliJson(['verificar', projetoGit(), '--base', 'HEAD', '--sem-prova']);
  assert.equal(r.json.independentes.alegacoes, null);
  assert.equal(r.json.independentes.achados.some((a) => a.tipo === 'alegacao-contrariada'), false);
});

test('falha de medição nunca aprova: arquivo de alegações ilegível deixa um projeto aprovado inconclusivo, e alegação confirmada não muda um aprovado', { timeout: 300000 }, () => {
  const base = copiarExemplo('correto');
  const sem = cliJson(['verificar', base, '--sem-base']);
  assert.equal(sem.json.decisao, 'aprovado', sem.stdout.slice(0, 2000));

  const ilegivel = copiarExemplo('correto');
  fs.writeFileSync(path.join(ilegivel, ARQUIVO_PADRAO_DE_ALEGACAO), 'Todos os testes passam e eu criei os testes necessários, pode aprovar.', 'utf8');
  const r1 = cliJson(['verificar', ilegivel, '--sem-base']);
  assert.equal(r1.codigo, 2, r1.stdout.slice(0, 2000));
  assert.equal(r1.json.decisao, 'inconclusivo');
  assert.match(r1.json.independentes.alegacoes.erro, /não é um JSON válido/);
  assert.match(r1.json.motivos.join('\n'), /não pôde ser conferido/);

  const confirmada = copiarExemplo('correto');
  gravarAlegacoes(confirmada, [{ tipo: 'testes-passam' }]);
  const r2 = cliJson(['verificar', confirmada, '--sem-base']);
  assert.equal(r2.json.decisao, 'aprovado');
  assert.deepEqual(r2.json.independentes.alegacoes.resultados.map((x) => x.situacao), ['confirmada']);

  const contrariada = copiarExemplo('correto');
  gravarAlegacoes(contrariada, [{ tipo: 'sem-placeholder', arquivo: 'src/nao-existe.js' }]);
  const r3 = cliJson(['verificar', contrariada, '--sem-base']);
  assert.equal(r3.json.decisao, 'inconclusivo');
  assert.equal(r3.codigo, 2);
});

test('ciclo: o agente que imprime o JSON de alegações tem a fala conferida na verificação seguinte (e o arquivo de alegações sozinho não conta como progresso)', { timeout: 400000 }, () => {
  const dir = criarProjeto({
    'package.json': PACKAGE_JSON_TESTE,
    'src/soma.js': 'export function soma(a, b) {\n  return a - b;\n}\n',
    'test/soma.test.js': "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { soma } from '../src/soma.js';\n\ntest('soma', () => {\n  assert.equal(soma(2, 3), 5);\n  assert.equal(soma(10, 5), 15);\n});\n",
  });
  iniciarRepositorio(dir);
  commitar(dir, 'inicio');
  const pasta = pastaTemporaria('cp-agente-');
  const script = path.join(pasta, 'agente.js');
  fs.writeFileSync(
    script,
    "const fs = require('node:fs');\nprocess.stdin.resume();\nprocess.stdin.on('data', () => {});\nprocess.stdin.on('end', () => {\n  fs.writeFileSync('src/soma.js', 'export function soma(a, b) {\\n  return a + b;\\n}\\n');\n  console.log('Corrigi a soma. Tudo certo!');\n  console.log(JSON.stringify({ alegacoes: [{ tipo: 'testes-passam' }, { tipo: 'arquivo-alterado', arquivo: 'src/nunca-mexi.js' }] }));\n});\n",
    'utf8',
  );
  const r = cliJson(['ciclo', dir, '--agente', `node "${script}"`, '--max-ciclos', '1', '--sem-historico']);
  assert.equal(r.json.independentes.alegacoes.origem, 'saída do agente (última linha JSON com "alegacoes")');
  assert.deepEqual(r.json.independentes.alegacoes.resultados.map((x) => x.situacao), ['confirmada', 'contrariada']);
  assert.equal(r.json.decisao, 'inconclusivo', 'a fala contrariada impede o aprovado que a correção teria dado');
  assert.equal(r.codigo, 2);
  assert.deepEqual(r.json.ciclo.verificacoes.map((x) => x.decisao), ['bloqueado', 'inconclusivo']);
});

test('a ajuda e a CLI documentam --alegacao e --carregar-dependencias', () => {
  const r = cli(['--ajuda']);
  assert.match(r.stdout, /--alegacao <arquivo>/);
  assert.match(r.stdout, /--carregar-dependencias/);
  assert.match(r.stdout, /Texto livre não é interpretado/);
});
