// Gerador opcional de testes (--gerador "<comando>"). Os testes de verdade usam um gerador falso em Node.js, sem
// nenhuma IA. O que se prova aqui: o gerador recebe critérios, documentação e assinaturas (nunca corpo de função);
// o que ele gera roda numa cópia; o resultado é hipótese e nunca aprova nem bloqueia; gerador que falha ou não devolve
// nada nunca vira aprovação.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { cliJson, copiarExemplo, hashDaArvore, pastaTemporaria } from './ajuda.js';
import { ADAPTADORES } from '../src/ecossistemas/index.js';
import { detectarMotor, inspecionarImagem } from '../src/isolamento.js';
import { DIRETORIO_DOS_GERADOS, coletarAssinaturas, comandoIndicadoPeloGerador, comandoPadraoDosGerados, lerGerados, montarEntradaDoGerador } from '../src/gerador.js';

const barras = (p) => p.replace(/\\/g, '/');

/** Cria um gerador falso: grava o stdin em "dump.json" (se o argumento existir) e roda "corpo". Devolve o comando e o caminho do dump. */
function geradorFalso(corpo) {
  const pasta = pastaTemporaria('cp-gerador-');
  const script = path.join(pasta, 'gerador.mjs');
  const dump = path.join(pasta, 'dump.json');
  fs.writeFileSync(
    script,
    `import fs from 'node:fs';\nlet entrada = '';\nprocess.stdin.setEncoding('utf8');\nfor await (const c of process.stdin) entrada += c;\nfs.writeFileSync(process.argv[2], entrada);\nconst escrever = (rel, texto) => { fs.mkdirSync('${DIRETORIO_DOS_GERADOS}', { recursive: true }); fs.writeFileSync('${DIRETORIO_DOS_GERADOS}/' + rel, texto); };\n${corpo}\n`,
  );
  return { comando: `node "${barras(script)}" "${barras(dump)}"`, dump, lerEntrada: () => JSON.parse(fs.readFileSync(dump, 'utf8')) };
}

const TESTE_PASSA = "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { soma } from '../src/calc.js';\ntest('soma gerada', () => assert.equal(soma(2, 3), 5));\n";
const TESTE_FALHA = "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { soma } from '../src/calc.js';\ntest('soma gerada errada', () => assert.equal(soma(2, 3), 6));\n";
const comTeste = (nome, texto) => `escrever(${JSON.stringify(nome)}, ${JSON.stringify(texto)});`;

test('os testes gerados que passam são hipótese: com o projeto aprovado a decisão segue aprovada, e a pasta original não é tocada', () => {
  const dir = copiarExemplo('verificacoes-ok');
  const antes = hashDaArvore(dir);
  const g = geradorFalso(comTeste('soma.test.js', TESTE_PASSA));
  const r = cliJson(['verificar', dir, '--sem-base', '--gerador', g.comando]);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'aprovado');
  const ger = r.json.independentes.gerador;
  assert.equal(ger.situacao, 'passou');
  assert.equal(ger.hipotese, true);
  assert.match(ger.aviso, /nunca aprovam e nunca bloqueiam/);
  assert.deepEqual(ger.arquivos, ['soma.test.js']);
  assert.equal(hashDaArvore(dir), antes, 'os testes gerados rodam numa cópia: a pasta original não muda');
  assert.equal(fs.existsSync(path.join(dir, DIRETORIO_DOS_GERADOS)), false);
  assert.ok(r.json.execucoes.some((e) => e.tipo === 'gerador') && r.json.execucoes.some((e) => e.tipo === 'teste-gerado'), 'as duas execuções passam pelo executor e estão no registro');
  assert.match(r.json.motivos.join('\n'), /testes gerados por IA passaram .*hipótese, não evidência/);
});

test('o gerador recebe critérios, documentação e assinaturas, e nunca o corpo das funções', () => {
  const g = geradorFalso(comTeste('soma.test.js', TESTE_PASSA));
  const r = cliJson(['verificar', copiarExemplo('verificacoes-ok'), '--sem-base', '--sem-prova', '--gerador', g.comando]);
  assert.equal(r.json.independentes.gerador.situacao, 'passou', r.stdout + r.stderr);
  const e = g.lerEntrada();
  assert.equal(e.versao, 1);
  assert.equal(e.diretorioDeSaida, DIRETORIO_DOS_GERADOS);
  assert.deepEqual(e.criterios.map((c) => c.id), ['cli-soma', 'cli-sem-erro']);
  assert.ok(e.documentacao.some((d) => d.arquivo === 'README.md' && /Exemplo: verificações ok/.test(d.texto)));
  const calc = e.assinaturas.find((a) => a.arquivo === 'src/calc.js');
  assert.deepEqual(calc.simbolos.map((s) => s.nome).sort(), ['arredondar', 'maior', 'soma', 'versao']);
  assert.equal(calc.simbolos.find((s) => s.nome === 'soma').parametros, 'a, b');
  const texto = JSON.stringify(e);
  for (const corpo of ['return a + b', 'Math.round', 'fator', 'return b;']) assert.equal(texto.includes(corpo), false, `o corpo "${corpo}" não pode ir para o gerador`);
  assert.equal(e.assinaturas.some((a) => /test/.test(a.arquivo)), false, 'arquivo de teste não é código para o gerador');
  assert.equal(r.json.independentes.gerador.entrada.criterios, 2);
});

test('testes gerados que falham deixam inconclusivo e nunca bloqueiam', () => {
  const g = geradorFalso(comTeste('errado.test.js', TESTE_FALHA));
  const r = cliJson(['verificar', copiarExemplo('verificacoes-ok'), '--sem-base', '--gerador', g.comando]);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo');
  assert.equal(r.json.independentes.gerador.situacao, 'falhou');
  assert.match(r.json.motivos.join('\n'), /testes gerados por IA falharam .*hipótese a investigar, não prova de defeito/);
});

test('gerador que termina com erro, que não existe ou que não deixa testes NUNCA vira aprovado: inconclusivo', () => {
  const casos = [
    ['termina com código 1', geradorFalso('process.exit(1);').comando, 'nao-rodou', /terminou com código 1/],
    ['não existe', 'gerador-que-nao-existe-cp-4d21 --x', 'nao-rodou', /não existe|terminou com código/],
    ['não deixa nenhum arquivo', geradorFalso('// nada').comando, 'sem-testes', /não deixou nenhum arquivo/],
    ['arquivo que o comando padrão não alcança (.mjs)', geradorFalso(comTeste('fora.test.mjs', TESTE_PASSA)).comando, null, null],
    ['teste que nem carrega (módulo inexistente)', geradorFalso(comTeste('quebrado.test.js', "import x from '../src/nao-existe.js';\nconsole.log(x);\n")).comando, null, null],
  ];
  for (const [nome, comando, situacao, motivo] of casos) {
    const r = cliJson(['verificar', copiarExemplo('verificacoes-ok'), '--sem-base', '--gerador', comando]);
    assert.equal(r.codigo, 2, `${nome}: decisão ${r.json?.decisao}, gerador ${JSON.stringify(r.json?.independentes?.gerador?.situacao)}`);
    assert.equal(r.json.decisao, 'inconclusivo', nome);
    assert.notEqual(r.json.decisao, 'bloqueado', nome);
    if (situacao) assert.equal(r.json.independentes.gerador.situacao, situacao, nome);
    if (motivo) assert.match(r.json.independentes.gerador.motivo, motivo, nome);
  }
});

test('gerador que passa nunca ajuda a aprovar: suspeita, critério que falha e --sem-prova continuam como estavam', () => {
  const g = geradorFalso(comTeste('soma.test.js', TESTE_PASSA));
  const suspeita = cliJson(['verificar', copiarExemplo('placeholder-sem-teste'), '--sem-base', '--gerador', g.comando]);
  assert.equal(suspeita.codigo, 2, suspeita.stdout + suspeita.stderr);
  assert.equal(suspeita.json.independentes.gerador.situacao, 'passou');
  const bloqueado = cliJson(['verificar', copiarExemplo('criterio-falha'), '--sem-base', '--gerador', g.comando]);
  assert.equal(bloqueado.codigo, 1, bloqueado.stdout + bloqueado.stderr);
  assert.equal(bloqueado.json.decisao, 'bloqueado');
  const semProva = cliJson(['verificar', copiarExemplo('verificacoes-ok'), '--sem-base', '--sem-prova', '--gerador', g.comando]);
  assert.equal(semProva.codigo, 2, semProva.stdout + semProva.stderr);
});

test('testes gerados falhando não escondem um bloqueio verdadeiro: o critério que falha continua bloqueando', () => {
  const g = geradorFalso(comTeste('errado.test.js', TESTE_FALHA));
  const r = cliJson(['verificar', copiarExemplo('criterio-falha'), '--sem-base', '--gerador', g.comando]);
  assert.equal(r.codigo, 1, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'bloqueado');
});

test('o que o teste gerado escreve fica na cópia, e o comando pode ser indicado pelo gerador na última linha do stdout', () => {
  const dir = copiarExemplo('verificacoes-ok');
  const g = geradorFalso(
    [
      comTeste('marca.test.mjs', "import test from 'node:test';\nimport fs from 'node:fs';\ntest('grava', () => { fs.writeFileSync('marca-do-gerado.txt', 'x'); });\n"),
      `console.log(JSON.stringify({ comando: 'node --test "${DIRETORIO_DOS_GERADOS}/**/*.mjs"' }));`,
    ].join('\n'),
  );
  const r = cliJson(['verificar', dir, '--sem-base', '--sem-prova', '--gerador', g.comando]);
  assert.equal(r.json.independentes.gerador.situacao, 'passou', r.stdout + r.stderr);
  assert.match(r.json.independentes.gerador.comandoDosTestes, /\*\.mjs/);
  assert.equal(fs.existsSync(path.join(dir, 'marca-do-gerado.txt')), false, 'a escrita foi na cópia');
});

test('as opções do gerador são erro de uso fora do "verificar" ou vazias', () => {
  const dir = copiarExemplo('verificacoes-ok');
  for (const args of [['verificar', dir, '--gerador', ''], ['investigar', dir, '--gerador', 'x'], ['investigar', dir, '--consultar-registro']]) {
    const r = cliJson(args);
    assert.equal(r.codigo, 3, `${args.join(' ')}: ${r.stdout}${r.stderr}`);
  }
});

test('lerGerados ignora o que está fora da pasta e rejeita o grande demais; comandos padrão por ecossistema', () => {
  const raiz = pastaTemporaria('cp-gerados-');
  fs.mkdirSync(path.join(raiz, DIRETORIO_DOS_GERADOS, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(raiz, DIRETORIO_DOS_GERADOS, 'sub', 'a.test.js'), 'x');
  fs.writeFileSync(path.join(raiz, DIRETORIO_DOS_GERADOS, 'grande.js'), Buffer.alloc(300 * 1024));
  fs.writeFileSync(path.join(raiz, 'fora.js'), 'x');
  const { arquivos, rejeitados } = lerGerados(raiz);
  assert.deepEqual(arquivos.map((a) => a.rel), ['sub/a.test.js']);
  assert.match(rejeitados.join('\n'), /grande\.js: grande demais/);
  assert.match(comandoPadraoDosGerados('node'), /node --test/);
  assert.match(comandoPadraoDosGerados('python'), /unittest discover/);
  assert.equal(comandoPadraoDosGerados('go'), null);
  assert.equal(comandoIndicadoPeloGerador('texto\n{"comando": "make t"}\n'), 'make t');
  assert.equal(comandoIndicadoPeloGerador('texto\n'), null);
  assert.equal(comandoIndicadoPeloGerador('{"comando": ""}'), null);
});

test('assinaturas: Python e Go entram só com nomes públicos e parâmetros', () => {
  const dir = pastaTemporaria('cp-assinaturas-');
  fs.writeFileSync(path.join(dir, 'm.py'), 'def soma(a, b):\n    segredo = 42\n    return a + b\n\nclass Conta:\n    pass\n');
  fs.writeFileSync(path.join(dir, 'm.go'), 'package m\n\nfunc Soma(a, b int) int {\n\treturn a + b\n}\n\nfunc interna() {}\n');
  const { assinaturas } = coletarAssinaturas(dir, ['m.py', 'm.go']);
  const entrada = montarEntradaDoGerador({ criterios: [], documentacao: [], assinaturas });
  assert.deepEqual(assinaturas.find((a) => a.arquivo === 'm.py').simbolos.map((s) => s.nome), ['soma', 'Conta']);
  assert.deepEqual(assinaturas.find((a) => a.arquivo === 'm.go').simbolos.map((s) => s.nome), ['Soma']);
  for (const corpo of ['segredo = 42', 'return a + b', 'interna']) assert.equal(entrada.includes(corpo), false, corpo);
});

// ---- Com contêiner (só onde o Docker responde e a imagem do Node.js já está baixada) ---------------------------

const motor = detectarMotor();
const imagemDoNode = ADAPTADORES.find((a) => a.id === 'node').imagemDeConteiner;
const imagem = motor.ok ? inspecionarImagem(motor, imagemDoNode) : { ok: false, motivo: motor.motivo };
const SKIP = imagem.ok ? false : `contêiner indisponível neste ambiente: ${imagem.motivo}`;

const nomesVivos = (pid) => spawnSync(motor.nome, ['ps', '-a', '--filter', `name=contraprova-${pid}-`, '--format', '{{.Names}}'], { encoding: 'utf8', windowsHide: true }).stdout.trim();

test('com --isolamento conteiner, critérios, gerador e testes gerados rodam no contêiner, com o ambiente filtrado e sem deixar contêiner', { skip: SKIP }, () => {
  const dir = copiarExemplo('verificacoes-ok');
  const config = JSON.parse(fs.readFileSync(path.join(dir, 'contraprova.json'), 'utf8'));
  config.criterios.push(
    { id: 'plataforma', descricao: 'o critério roda dentro do contêiner Linux', comando: 'node -p "process.platform + \'/\' + (process.env.CP_SEGREDO_CONTEINER ?? \'ausente\')"', esperado: { codigo: 0, saidaContem: 'linux/ausente' } },
  );
  fs.writeFileSync(path.join(dir, 'contraprova.json'), `${JSON.stringify(config, null, 2)}\n`);
  const antes = hashDaArvore(dir);
  // Gerador em linha de comando só (o script de fora do projeto não existe dentro do contêiner): lê o stdin e grava um teste.
  const gerador = `node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const fs=require('fs');const e=JSON.parse(s);fs.mkdirSync('${DIRETORIO_DOS_GERADOS}',{recursive:true});fs.writeFileSync('${DIRETORIO_DOS_GERADOS}/g.test.js','import test from \\'node:test\\';\\nimport assert from \\'node:assert/strict\\';\\ntest(\\'plataforma\\',()=>assert.equal(process.platform,\\'linux\\'));\\ntest(\\'criterios\\',()=>assert.equal(' + e.criterios.length + ',3));\\n');})"`;
  const r = cliJson(['verificar', dir, '--sem-base', '--sem-prova', '--isolamento', 'conteiner', '--gerador', gerador], { env: { CP_SEGREDO_CONTEINER: 'segredo-que-nao-pode-chegar-7a2e' } });
  assert.equal(r.json.isolamento.modo, 'conteiner', r.stdout + r.stderr);
  const crit = r.json.independentes.criterios.resultados;
  assert.deepEqual(crit.map((c) => [c.id, c.situacao]), [['cli-soma', 'passou'], ['cli-sem-erro', 'passou'], ['plataforma', 'passou']], JSON.stringify(crit));
  assert.equal(JSON.stringify(r.json).includes('segredo-que-nao-pode-chegar-7a2e'), false);
  const ger = r.json.independentes.gerador;
  assert.equal(ger.situacao, 'passou', JSON.stringify(ger));
  assert.deepEqual(ger.arquivos, ['g.test.js']);
  assert.match(ger.comandoDosTestes, /contraprova_gerados/);
  for (const t of ['criterio', 'gerador', 'teste-gerado']) assert.ok(r.json.execucoes.some((e) => e.tipo === t), `faltou a execução ${t}`);
  assert.equal(hashDaArvore(dir), antes, 'a pasta original ficou idêntica');
  assert.equal(nomesVivos(r.pid), '', 'nenhum contêiner deste processo pode ter ficado (filtrado pelo pid da execução)');
});

test('com --isolamento conteiner e sem motor, critério e gerador não rodam no host: inconclusivo', () => {
  const dir = copiarExemplo('verificacoes-ok');
  const vazio = pastaTemporaria('cp-path-vazio-');
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^path$/i.test(k)) delete env[k];
  env.PATH = vazio;
  const marca = path.join(pastaTemporaria('cp-marca-'), 'executou.txt');
  const g = geradorFalso(`fs.writeFileSync(${JSON.stringify(marca)}, 'rodou');`);
  const saida = pastaTemporaria('cp-saida-');
  const r = spawnSync(process.execPath, [path.resolve(import.meta.dirname, '..', 'bin', 'contraprova.js'), 'verificar', dir, '--sem-base', '--sem-prova', '--isolamento', 'conteiner', '--gerador', g.comando, '--json', '--saida', saida], { encoding: 'utf8', env, windowsHide: true, timeout: 120000 });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  const json = JSON.parse(r.stdout);
  assert.equal(json.decisao, 'inconclusivo');
  assert.equal(fs.existsSync(marca), false, 'o gerador não pode ter rodado fora do contêiner');
  assert.equal(json.execucoes.length, 0, 'nada pode ter sido executado');
  for (const c of json.independentes.criterios.resultados) assert.equal(c.situacao, 'nao-rodou');
});
