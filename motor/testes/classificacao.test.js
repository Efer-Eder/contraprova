import test from 'node:test';
import assert from 'node:assert/strict';
import { trechoDeDefeitoInvalido, trechoDeFalhaDeAmbiente } from '../src/classificar.js';
import { validarConfiguracao } from '../src/configuracao.js';
import { montarAmbiente } from '../src/executar.js';
import { classificarExecucao, resumirMutantes } from '../src/provar.js';
import { ehArquivoDeAmbiente } from '../src/util.js';

const falha = (saida) => ({ codigo: 1, saida, tempoEsgotado: false, naoExecutavel: false, erroDeExecucao: null });

test('defeito que não compila ou não importa é inválido (Node)', () => {
  const casos = [
    '/tmp/x/src/a.js:3\n  return a +* b;\n            ^\nSyntaxError: Unexpected token \'*\'',
    "Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'NaN' imported from /tmp/x/src/a.js",
    "Error: Cannot find module './plugins/NaN.js'",
    "src/a.ts(3,10): error TS2362: The left-hand side of an arithmetic operation must be of type 'any'.",
  ];
  for (const c of casos) {
    assert.equal(classificarExecucao(falha(c), 'tudo certo\n', 'src/a.js').resultado, 'inválido', c);
    assert.ok(trechoDeDefeitoInvalido(c, '', 'src/a.js'), c);
  }
});

test('defeito que não compila ou não importa é inválido (Python)', () => {
  const casos = [
    'E   SyntaxError: invalid syntax',
    'E   ModuleNotFoundError: No module named \'calc\'',
    '____ ERROR collecting test_calc.py ____',
    'ImportError while importing test module \'/tmp/x/test_calc.py\'.',
    'ImportError: Failed to import test module: test_calc',
    'IndentationError: unexpected indent',
  ];
  for (const c of casos) assert.equal(classificarExecucao(falha(c), '', 'calc.py').resultado, 'inválido', c);
});

test('falha de comportamento NÃO é inválida, nem erros de referência ou de tipo causados pelo defeito', () => {
  const casos = [
    'AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:\n  -1 !== 3',
    'ReferenceError: x is not defined',
    "TypeError: Cannot read properties of undefined (reading 'a')",
    'E   NameError: name \'x\' is not defined',
    'E   assert 2 == 3',
  ];
  for (const c of casos) assert.equal(classificarExecucao(falha(c), '', 'src/a.js').resultado, 'detectado', c);
});

test('um sinal que já aparecia na execução base não invalida o defeito', () => {
  const linha = "SyntaxError: Unexpected token '}' (o teste verifica este erro de propósito)";
  assert.equal(classificarExecucao(falha(`${linha}\nAssertionError: -1 !== 3`), `${linha}\n`, 'src/a.js').resultado, 'detectado');
  assert.equal(classificarExecucao(falha(`${linha}\nSyntaxError: outra coisa`), `${linha}\n`, 'src/a.js').resultado, 'inválido');
});

test('classificarExecucao: tempo esgotado, erro do motor e sucesso', () => {
  assert.equal(classificarExecucao({ ...falha(''), tempoEsgotado: true, codigo: null }, '', 'a.js').resultado, 'tempo esgotado');
  assert.equal(classificarExecucao({ ...falha(''), naoExecutavel: true }, '', 'a.js').resultado, 'erro');
  assert.equal(classificarExecucao({ ...falha(''), codigo: 0 }, '', 'a.js').resultado, 'não detectado');
});

test('resumirMutantes separa válidos, inválidos, tempo esgotado e erros; só detectado conta como detecção', () => {
  const r = resumirMutantes(
    ['detectado', 'detectado', 'não detectado', 'tempo esgotado', 'inválido', 'erro'].map((resultado) => ({ resultado })),
  );
  assert.deepEqual(r, { total: 6, validos: 4, detectados: 2, tempoEsgotado: 1, naoDetectados: 1, invalidos: 1, erros: 1 });
});

test('falha de ambiente na execução principal: módulo ou pacote ausente, erro de coleta do pytest', () => {
  assert.match(trechoDeFalhaDeAmbiente("Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'x' imported from y"), /Cannot find package 'x'/);
  assert.match(trechoDeFalhaDeAmbiente("E   ModuleNotFoundError: No module named 'x'"), /ModuleNotFoundError/);
  assert.ok(trechoDeFalhaDeAmbiente('ERROR collecting test_a.py'));
  assert.equal(trechoDeFalhaDeAmbiente('AssertionError: 1 !== 2\nSyntaxError: x'), null);
  assert.equal(trechoDeFalhaDeAmbiente(''), null);
});

test('arquivos de ambiente: .env e .env.* ficam de fora, os modelos não', () => {
  for (const n of ['.env', '.env.local', '.env.production', '.ENV']) assert.equal(ehArquivoDeAmbiente(n), true, n);
  for (const n of ['.env.example', '.env.sample', '.env.template', 'env.js', 'meu.env', '.environment']) assert.equal(ehArquivoDeAmbiente(n), false, n);
});

test('ambiente filtrado: só a lista permitida e os nomes declarados; herdar passa tudo', () => {
  const antes = { ...process.env };
  process.env.CP_SEGREDO_X = 'a';
  process.env.CP_DECLARADA_Y = 'b';
  process.env.AWS_SECRET_ACCESS_KEY = 'c';
  process.env.GITHUB_TOKEN = 'd';
  process.env.NODE_OPTIONS = '--require ./x.js';
  process.env.LC_ALL = 'C';
  try {
    const f = montarAmbiente({ extras: ['CP_DECLARADA_Y'] });
    assert.equal(f.env.CP_DECLARADA_Y, 'b');
    for (const n of ['CP_SEGREDO_X', 'AWS_SECRET_ACCESS_KEY', 'GITHUB_TOKEN', 'NODE_OPTIONS']) assert.equal(n in f.env, false, n);
    assert.equal(f.env.LC_ALL, 'C');
    assert.ok(Object.keys(f.env).some((n) => n.toUpperCase() === 'PATH'));
    assert.equal(f.env.PYTHONDONTWRITEBYTECODE, '1');
    assert.deepEqual(f.descricao, { modo: 'filtrado', repassadosAlemDoPadrao: ['CP_DECLARADA_Y'] });
    const h = montarAmbiente({ herdar: true });
    assert.equal(h.env.CP_SEGREDO_X, 'a');
    assert.equal(h.descricao.modo, 'herdado');
  } finally {
    for (const n of ['CP_SEGREDO_X', 'CP_DECLARADA_Y', 'AWS_SECRET_ACCESS_KEY', 'GITHUB_TOKEN', 'NODE_OPTIONS', 'LC_ALL']) {
      if (n in antes) process.env[n] = antes[n];
      else delete process.env[n];
    }
  }
});

test('contraprova.json: "ambiente" aceita só uma lista de nomes', () => {
  const ok = validarConfiguracao(JSON.stringify({ esquema: 1, ambiente: ['A_B', 'C', 'A_B'] }));
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.dados.ambiente, ['A_B', 'C']);
  for (const ruim of ['A', ['A=1'], [1], ['com espaco'], [''], { A: 'valor' }]) {
    assert.equal(validarConfiguracao(JSON.stringify({ esquema: 1, ambiente: ruim })).ok, false, JSON.stringify(ruim));
  }
});
