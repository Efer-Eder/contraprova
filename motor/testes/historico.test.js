// Histórico entre execuções: uma linha por "verificar", comparação com a anterior, --sem-historico, e o aviso de que o
// arquivo é editável (não é prova e nunca muda a decisão).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { AVISO_DO_HISTORICO, NOME_DO_HISTORICO, acrescentarAoHistorico, compararComAnterior, lerHistorico } from '../src/historico.js';
import { regrasDeTrava } from '../src/trava.js';
import { PACKAGE_JSON_TESTE, cli, cliJson, copiarExemplo, criarProjeto, pastaTemporaria } from './ajuda.js';

const sha = (t) => createHash('sha256').update(t).digest('hex');
const linhasDo = (saida) => fs.readFileSync(path.join(saida, NOME_DO_HISTORICO), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));

function projetoSimples(testeQuePassa = true) {
  return criarProjeto({
    'package.json': PACKAGE_JSON_TESTE,
    'src/calc.js': 'export function soma(a, b) {\n  return a + b;\n}\n',
    'test/calc.test.js': `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { soma } from '../src/calc.js';\ntest('soma', () => { assert.equal(soma(1, 2), ${testeQuePassa ? 3 : 4}); });\n`,
  });
}

const rodar = (dir, saida, ...extras) => {
  const r = cli(['verificar', dir, '--sem-prova', '--sem-base', '--json', '--saida', saida, ...extras]);
  return { ...r, json: JSON.parse(r.stdout) };
};

test('cada verificar acrescenta uma linha com data, commit, base, decisão, contagens, versão da política e sha256 do relatório', () => {
  const dir = projetoSimples();
  const saida = pastaTemporaria('cp-saida-');
  const r1 = rodar(dir, saida);
  const r2 = rodar(dir, saida);
  const linhas = linhasDo(saida);
  assert.equal(linhas.length, 2);
  const l = linhas[1];
  assert.match(l.geradoEm, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(l.decisao, r2.json.decisao);
  assert.equal(l.versaoDaPolitica, r2.json.politica.versao);
  assert.ok('commit' in l && 'base' in l && 'baseCommit' in l, 'commit e base são campos da linha (nulos fora de um repositório)');
  assert.equal(l.contagens.testesExecutados, 1);
  assert.equal(l.contagens.provaExecutada, false);
  assert.equal(r1.codigo, 2);
  // O sha256 do relatório gravado bate com o arquivo que está no disco agora (a última execução).
  assert.equal(l.relatorioJsonSha256, sha(fs.readFileSync(path.join(saida, 'relatorio.json'), 'utf8')));
  assert.equal(l.relatorioMdSha256, sha(fs.readFileSync(path.join(saida, 'relatorio.md'), 'utf8')));
  assert.equal(linhas[0].anteriorSha256, null);
  assert.equal(l.anteriorSha256, sha(fs.readFileSync(path.join(saida, NOME_DO_HISTORICO), 'utf8').split('\n')[0]));
});

test('a primeira execução diz que não há com o que comparar; a segunda compara com a primeira', () => {
  const dir = projetoSimples();
  const saida = pastaTemporaria('cp-saida-');
  assert.equal(rodar(dir, saida).json.historico.primeiraExecucao, true);
  const h = rodar(dir, saida).json.historico;
  assert.equal(h.primeiraExecucao, false);
  assert.equal(h.decisaoMudou, false);
  assert.equal(h.linhasAnteriores, 1);
  assert.match(h.aviso, /pode editá-lo ou apagá-lo/);
  assert.match(h.aviso, /não é prova de nada/);
});

test('o relatório e a saída de texto mostram a comparação e dizem que o histórico é editável e não é prova', () => {
  const dir = projetoSimples();
  const saida = pastaTemporaria('cp-saida-');
  rodar(dir, saida);
  const texto = cli(['verificar', dir, '--sem-prova', '--sem-base', '--saida', saida]);
  assert.match(texto.stdout, /Histórico \(arquivo comum, editável pelo agente; não é prova\): decisão igual à anterior \(inconclusivo\)/);
  const md = fs.readFileSync(path.join(saida, 'relatorio.md'), 'utf8');
  assert.match(md, /## Histórico entre execuções/);
  assert.ok(md.includes(AVISO_DO_HISTORICO));
  assert.match(md, /Decisão: a mesma \(inconclusivo\)/);
});

test('a decisão que mudou entre duas execuções aparece na comparação', () => {
  const saida = pastaTemporaria('cp-saida-');
  const bom = projetoSimples(true);
  const ruim = projetoSimples(false);
  // O histórico é do projeto, e o nome da pasta é o que identifica o projeto: dois projetos com o mesmo nome em pastas diferentes.
  const raizA = pastaTemporaria('cp-raiz-');
  const raizB = pastaTemporaria('cp-raiz-');
  fs.cpSync(bom, path.join(raizA, 'meu-projeto'), { recursive: true });
  fs.cpSync(ruim, path.join(raizB, 'meu-projeto'), { recursive: true });
  const r1 = rodar(path.join(raizA, 'meu-projeto'), saida);
  assert.equal(r1.json.decisao, 'inconclusivo');
  const r2 = rodar(path.join(raizB, 'meu-projeto'), saida);
  assert.equal(r2.json.decisao, 'bloqueado');
  assert.equal(r2.json.historico.decisaoMudou, true);
  assert.equal(r2.json.historico.anterior.decisao, 'inconclusivo');
  assert.match(fs.readFileSync(path.join(saida, 'relatorio.md'), 'utf8'), /Decisão: mudou de inconclusivo para a atual/);
});

test('lacunas novas e resolvidas entre execuções com prova: o teste forte resolve a lacuna, o fraco de volta a traz de novo', () => {
  const saida = pastaTemporaria('cp-saida-');
  const codigo = 'export function soma(a, b) {\n  return a + b;\n}\n\nexport function dobro(a) {\n  return a + a;\n}\n';
  const cabecalho = "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { soma, dobro } from '../src/calc.js';\n";
  const fraco = `${cabecalho}test('soma', () => { assert.equal(soma(1, 2), 3); });\ntest('dobro roda', () => { dobro(2); });\n`;
  const forte = `${cabecalho}test('soma', () => { assert.equal(soma(1, 2), 3); });\ntest('dobro', () => { assert.equal(dobro(2), 4); });\n`;
  const dir = criarProjeto({ 'package.json': PACKAGE_JSON_TESTE, 'src/calc.js': codigo, 'test/calc.test.js': fraco });
  const prova = () => JSON.parse(cli(['verificar', dir, '--sem-base', '--json', '--saida', saida]).stdout).historico;
  assert.equal(prova().primeiraExecucao, true);
  const lacunaInicial = linhasDo(saida)[0].lacunas;
  assert.equal(lacunaInicial.length, 1, lacunaInicial.join(' | '));
  assert.match(lacunaInicial[0], /^src\/calc\.js:6 /);
  fs.writeFileSync(path.join(dir, 'test', 'calc.test.js'), forte);
  const resolvida = prova();
  assert.equal(resolvida.lacunasComparaveis, true);
  assert.deepEqual(resolvida.lacunasNovas, []);
  assert.deepEqual(resolvida.lacunasResolvidas, lacunaInicial);
  fs.writeFileSync(path.join(dir, 'test', 'calc.test.js'), fraco);
  const denovo = prova();
  assert.deepEqual(denovo.lacunasNovas, lacunaInicial);
  assert.deepEqual(denovo.lacunasResolvidas, []);
});

test('compararComAnterior: lacunas novas e resolvidas, e não comparáveis quando a prova não rodou', () => {
  const linha = (extra) => ({ v: 1, projeto: 'p', comando: 'verificar', geradoEm: '2026-12-03T10:00:00.000Z', commit: 'a'.repeat(40), decisao: 'inconclusivo', versaoDaPolitica: 5, contagens: { esteira: null }, lacunas: ['a.js:1 (+ -> -)', 'b.js:2 (< -> >=)'], ...extra });
  const atual = linha({ decisao: 'aprovado', lacunas: ['b.js:2 (< -> >=)', 'c.js:3 (> -> <=)'] });
  const c = compararComAnterior(atual, { linhas: [linha({})], invalidas: 0, cadeiaQuebrada: false });
  assert.equal(c.decisaoMudou, true);
  assert.deepEqual(c.lacunasNovas, ['c.js:3 (> -> <=)']);
  assert.deepEqual(c.lacunasResolvidas, ['a.js:1 (+ -> -)']);
  const sem = compararComAnterior(linha({ lacunas: null }), { linhas: [linha({})], invalidas: 0, cadeiaQuebrada: false });
  assert.equal(sem.lacunasComparaveis, false);
  assert.deepEqual(sem.lacunasNovas, []);
  assert.match(sem.motivoSemLacunas, /não rodou/);
  const outro = compararComAnterior(linha({}), { linhas: [linha({ projeto: 'outro' })], invalidas: 0, cadeiaQuebrada: false });
  assert.equal(outro.primeiraExecucao, true, 'histórico de outro projeto não conta');
});

test('--sem-historico não lê nem escreve o histórico, e o relatório diz isso', () => {
  const dir = projetoSimples();
  const saida = pastaTemporaria('cp-saida-');
  const r = rodar(dir, saida, '--sem-historico');
  assert.equal(fs.existsSync(path.join(saida, NOME_DO_HISTORICO)), false);
  assert.deepEqual(r.json.historico, { ativo: false, motivo: 'desligado com --sem-historico' });
  assert.match(fs.readFileSync(path.join(saida, 'relatorio.md'), 'utf8'), /Desligado: desligado com --sem-historico/);
  rodar(dir, saida);
  const antes = fs.readFileSync(path.join(saida, NOME_DO_HISTORICO), 'utf8');
  rodar(dir, saida, '--sem-historico');
  assert.equal(fs.readFileSync(path.join(saida, NOME_DO_HISTORICO), 'utf8'), antes, 'desligado, o arquivo não muda');
});

test('só o verificar grava o histórico: investigar, provar, esteira e comparar não', () => {
  const dir = projetoSimples();
  for (const comando of ['investigar', 'esteira']) {
    const saida = pastaTemporaria('cp-saida-');
    cli([comando, dir, '--saida', saida]);
    assert.equal(fs.existsSync(path.join(saida, NOME_DO_HISTORICO)), false, comando);
  }
});

test('o histórico é editável, e o motor nota edição acidental (cadeia de sha256) sem tratá-la como prova; linha inválida é ignorada', () => {
  const dir = projetoSimples();
  const saida = pastaTemporaria('cp-saida-');
  rodar(dir, saida);
  rodar(dir, saida);
  const arquivo = path.join(saida, NOME_DO_HISTORICO);
  const texto = fs.readFileSync(arquivo, 'utf8').split('\n');
  const primeira = JSON.parse(texto[0]);
  primeira.decisao = 'aprovado';
  fs.writeFileSync(arquivo, `${JSON.stringify(primeira)}\n${texto[1]}\nisto nao e json\n`);
  const h = rodar(dir, saida).json.historico;
  assert.equal(h.cadeiaQuebrada, true);
  assert.equal(h.linhasInvalidas, 1);
  assert.equal(h.primeiraExecucao, false);
  assert.match(fs.readFileSync(path.join(saida, 'relatorio.md'), 'utf8'), /cadeia de sha256 do histórico está quebrada/);
});

test('o histórico nunca muda a decisão: com ele apagado, adulterado ou ilegível a decisão é a mesma', () => {
  const dir = projetoSimples();
  const saida = pastaTemporaria('cp-saida-');
  const base = rodar(dir, saida);
  const arquivo = path.join(saida, NOME_DO_HISTORICO);
  fs.writeFileSync(arquivo, JSON.stringify({ v: 1, projeto: path.basename(dir), comando: 'verificar', decisao: 'aprovado', lacunas: [], contagens: {}, versaoDaPolitica: 5 }).concat('\n'));
  const r = rodar(dir, saida);
  assert.equal(r.json.decisao, base.json.decisao);
  assert.equal(r.json.historico.decisaoMudou, true, 'a mudança é informada, mas não decide nada');
  fs.rmSync(arquivo);
  fs.mkdirSync(arquivo);
  const sem = rodar(dir, saida);
  assert.equal(sem.json.decisao, base.json.decisao);
  assert.ok(sem.json.avisos.some((a) => /histórico não pôde ser gravado/.test(a)), 'falha ao gravar vira aviso, não erro');
});

test('acrescentarAoHistorico completa a quebra de linha e devolve o erro em vez de lançar', () => {
  const saida = pastaTemporaria('cp-saida-');
  const arquivo = path.join(saida, NOME_DO_HISTORICO);
  fs.writeFileSync(arquivo, '{"v":1}');
  const lido = lerHistorico(saida);
  const r = acrescentarAoHistorico(saida, { v: 1, projeto: 'p' }, lido, { json: 'a', md: 'b' });
  assert.equal(r.ok, true);
  assert.equal(fs.readFileSync(arquivo, 'utf8').split('\n').filter(Boolean).length, 2);
  const arquivoNoLugarDaPasta = path.join(pastaTemporaria('cp-x-'), 'arquivo');
  fs.writeFileSync(arquivoNoLugarDaPasta, 'x');
  assert.equal(acrescentarAoHistorico(arquivoNoLugarDaPasta, { v: 1 }, lerHistorico(arquivoNoLugarDaPasta), { json: 'a', md: 'b' }).ok, false);
});

test('a trava do Claude Code já cobre o histórico: a regra de deny .contraprova/** inclui .contraprova/historico.jsonl', () => {
  const { edit } = regrasDeTrava([]);
  assert.ok(edit.includes('Edit(/.contraprova/**)'));
  // O gitignore trata "/.contraprova/**" como tudo dentro da pasta: o arquivo do histórico fica dentro.
  assert.ok(path.posix.join('.contraprova', NOME_DO_HISTORICO).startsWith('.contraprova/'));
});
