// R5: sinal de implementação vazia ou simulada cruzado com a prova e com os testes, e dado fixado.
// O sinal sozinho nunca sobe; a combinação sobe para suspeita (inconclusivo) e cita as duas evidências.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PACKAGE_JSON_TESTE, cliJson, copiarExemplo, criarProjeto, pythonExiste } from './ajuda.js';
import { analisarPlaceholders } from '../src/placeholders.js';
import { coletarSinais } from '../src/sinais.js';
import { listarArquivos, DIRS_FORA_DO_INVENTARIO } from '../src/util.js';

const TESTE_QUE_CARREGA = (arquivo) => `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport * as m from '../src/${arquivo}';\ntest('carrega', () => assert.ok(m));\n`;
const VAZIA = "export function cobrar(valor) {\n  throw new Error('not implemented');\n}\n";

function analisar(arquivos, mutantes = [], foco = null) {
  const dir = criarProjeto({ 'package.json': PACKAGE_JSON_TESTE, ...arquivos });
  const lista = listarArquivos(dir, DIRS_FORA_DO_INVENTARIO);
  return analisarPlaceholders({ dir, arquivos: lista, sinais: coletarSinais(dir, lista).todos, mutantes, foco });
}

test('sinal em arquivo que nenhum teste carrega vira suspeita, com o sinal e a ausência de teste como evidência', () => {
  const r = analisar({ 'src/pagamento.js': VAZIA, 'src/a.js': 'export const a = 1;\n', 'test/a.test.js': TESTE_QUE_CARREGA('a.js') });
  assert.equal(r.achados.length, 1);
  const a = r.achados[0];
  assert.equal(a.tipo, 'implementacao-simulada-sem-prova');
  assert.equal(a.nivel, 'suspeita');
  assert.equal(a.arquivo, 'src/pagamento.js');
  assert.equal(a.linha, 2);
  assert.ok(a.evidencia.some((l) => /sinal nao-implementado em src\/pagamento\.js:2/.test(l)));
  assert.ok(a.evidencia.some((l) => /nenhum arquivo de teste carrega src\/pagamento\.js/.test(l)));
});

test('o mesmo sinal em arquivo que um teste carrega (direto ou por outro arquivo) NÃO sobe', () => {
  const direto = analisar({ 'src/pagamento.js': VAZIA, 'test/p.test.js': TESTE_QUE_CARREGA('pagamento.js') });
  assert.deepEqual(direto.achados, []);
  const indireto = analisar({
    'src/pagamento.js': VAZIA,
    'src/fachada.js': "export * from './pagamento.js';\n",
    'test/p.test.js': TESTE_QUE_CARREGA('fachada.js'),
  });
  assert.deepEqual(indireto.achados, []);
});

test('arquivo que o teste só cita pelo nome (processo filho, por exemplo) conta como carregado', () => {
  const r = analisar({ 'src/pagamento.js': VAZIA, 'test/p.test.js': "import test from 'node:test';\ntest('cli', () => { /* roda src/pagamento.js em outro processo */ });\n" });
  assert.deepEqual(r.achados, []);
});

test('sinal com defeito sobrevivente sobe e cita o defeito; defeito detectado ou de outro arquivo não', () => {
  const arquivos = { 'src/taxa.js': "export function t(v) {\n  return v * 2;\n}\nexport function exportar() {\n  throw new Error('not implemented');\n}\n", 'test/t.test.js': TESTE_QUE_CARREGA('taxa.js') };
  const sobrevivente = { id: 3, arquivo: 'src/taxa.js', linha: 3, troca: '* por /', resultado: 'não detectado' };
  const r = analisar(arquivos, [sobrevivente]);
  assert.equal(r.achados.length, 1);
  assert.ok(r.achados[0].evidencia.some((l) => /defeito #3 em src\/taxa\.js:3 .* sobreviveu/.test(l)));
  assert.ok(r.achados[0].evidencia.some((l) => /sinal nao-implementado/.test(l)));
  assert.deepEqual(analisar(arquivos, [{ ...sobrevivente, resultado: 'detectado' }]).achados, []);
  assert.deepEqual(analisar(arquivos, [{ ...sobrevivente, arquivo: 'src/outro.js' }]).achados, []);
});

test('falso positivo: TODO e FIXME sozinhos nunca sobem, nem em arquivo sem teste', () => {
  const r = analisar({ 'src/a.js': '// TODO: aceitar mais casos\n// FIXME: revisar\nexport const a = 1;\n', 'test/b.test.js': TESTE_QUE_CARREGA('b.js'), 'src/b.js': 'export const b = 1;\n' });
  assert.deepEqual(r.achados, []);
});

test('sem nenhum teste do ecossistema, "ninguém carrega" não é afirmado (falta de medição não vira suspeita)', () => {
  const r = analisar({ 'src/pagamento.js': VAZIA });
  assert.deepEqual(r.achados, []);
});

test('com foco (base), só os arquivos alterados contam', () => {
  const arquivos = { 'src/pagamento.js': VAZIA, 'src/a.js': 'export const a = 1;\n', 'test/a.test.js': TESTE_QUE_CARREGA('a.js') };
  assert.equal(analisar(arquivos, [], new Set(['src/pagamento.js'])).achados.length, 1);
  assert.deepEqual(analisar(arquivos, [], new Set(['src/a.js'])).achados, []);
});

test('dado fixado: função que ignora os parâmetros e devolve o literal que todos os testes esperam', () => {
  const r = analisar({
    'src/preco.js': 'export function precoComDesconto(preco, percentual) {\n  return 90;\n}\n',
    'test/preco.test.js': "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { precoComDesconto } from '../src/preco.js';\ntest('x', () => {\n  assert.equal(precoComDesconto(100, 10), 90);\n});\n",
  });
  assert.equal(r.achados.length, 1);
  assert.equal(r.achados[0].tipo, 'dado-fixado');
  assert.equal(r.achados[0].nivel, 'suspeita');
  assert.equal(r.achados[0].linha, 1);
  assert.match(r.achados[0].evidencia[1], /test\/preco\.test\.js:5/);
});

test('falso positivo do dado fixado: usa um parâmetro, não tem parâmetros, teste com outro valor, sem teste que a chame', () => {
  const teste = (corpo) => `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { f } from '../src/f.js';\ntest('x', () => {\n${corpo}\n});\n`;
  const casos = [
    ['usa o parâmetro', 'export function f(a) {\n  return a ? 90 : 90;\n}\n', teste('  assert.equal(f(1), 90);')],
    ['sem parâmetros', 'export function f() {\n  return 90;\n}\n', teste('  assert.equal(f(), 90);')],
    ['um teste espera outro valor', 'export function f(a) {\n  return 90;\n}\n', teste('  assert.equal(f(1), 90);\n  assert.equal(f(2), 80);')],
    ['ninguém chama', 'export function f(a) {\n  return 90;\n}\n', teste('  assert.ok(true);')],
    ['devolve o parâmetro', 'export function f(a) {\n  return a;\n}\n', teste('  assert.equal(f(90), 90);')],
  ];
  for (const [nome, codigo, t] of casos) {
    const r = analisar({ 'src/f.js': codigo, 'test/f.test.js': t });
    assert.deepEqual(r.achados.filter((a) => a.tipo === 'dado-fixado'), [], nome);
  }
});

test('dado fixado em Python', { skip: !pythonExiste() && 'sem Python neste ambiente' }, () => {
  const dir = criarProjeto({
    'pyproject.toml': '[project]\nname = "p"\nversion = "0.0.0"\n',
    'preco.py': 'def preco_com_desconto(preco, percentual):\n    return 90\n',
    'test_preco.py': 'import unittest\nfrom preco import preco_com_desconto\n\n\nclass T(unittest.TestCase):\n    def test_a(self):\n        self.assertEqual(preco_com_desconto(100, 10), 90)\n',
  });
  const lista = listarArquivos(dir, DIRS_FORA_DO_INVENTARIO);
  const r = analisarPlaceholders({ dir, arquivos: lista, sinais: [], mutantes: [] });
  assert.deepEqual(r.achados.map((a) => [a.tipo, a.arquivo, a.linha]), [['dado-fixado', 'preco.py', 1]]);
});

// ---- Pelo CLI ----------------------------------------------------------------------------------------------

test('exemplo placeholder-sem-teste: inconclusivo (2), com a suspeita e os testes do projeto passando', () => {
  const r = cliJson(['verificar', copiarExemplo('placeholder-sem-teste'), '--sem-base']);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo');
  assert.equal(r.json.execucaoDosTestes.codigoDeSaida, 0);
  const s = r.json.independentes.achados.filter((a) => a.nivel === 'suspeita');
  assert.deepEqual(s.map((a) => [a.tipo, a.arquivo]), [['implementacao-simulada-sem-prova', 'src/pagamento.js']]);
  assert.match(r.json.motivos.join('\n'), /implementacao-simulada-sem-prova/);
});

test('exemplo placeholder-mutante-sobrevivente: a suspeita cita o sinal e o defeito que sobreviveu', () => {
  const r = cliJson(['verificar', copiarExemplo('placeholder-mutante-sobrevivente'), '--sem-base']);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  const a = r.json.independentes.achados.find((x) => x.tipo === 'implementacao-simulada-sem-prova');
  assert.ok(a, JSON.stringify(r.json.independentes.achados));
  assert.equal(a.arquivo, 'src/taxa.js');
  assert.ok(a.evidencia.some((l) => /^sinal /.test(l)) && a.evidencia.some((l) => /sobreviveu/.test(l)), a.evidencia.join(' | '));
});

test('exemplo dado-fixado: inconclusivo com a suspeita dado-fixado', () => {
  const r = cliJson(['verificar', copiarExemplo('dado-fixado'), '--sem-base']);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.ok(r.json.independentes.achados.some((a) => a.tipo === 'dado-fixado' && a.nivel === 'suspeita' && a.arquivo === 'src/preco.js'));
});

test('--sem-prova: o sinal sem teste ainda é suspeita (não depende da prova) e nada vira aprovado', () => {
  const r = cliJson(['verificar', copiarExemplo('placeholder-sem-teste'), '--sem-base', '--sem-prova']);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.independentes.suspeitas, 1);
});

test('o exemplo verificacoes-ok (TODO, constante sem parâmetros, nome comum) fica aprovado e sem achados', () => {
  const r = cliJson(['verificar', copiarExemplo('verificacoes-ok'), '--sem-base']);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.deepEqual(r.json.independentes.achados, []);
});
