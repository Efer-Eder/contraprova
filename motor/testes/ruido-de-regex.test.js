// Redução do ruído dos sinais por nome em JavaScript: a palavra dentro de um literal de regex e a constante que só guarda o
// regex (e o uso dela) não são sinal. A palavra usada como dado, texto, comentário ou nome com valor continua sendo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { temNomeSuspeitoEmJs } from '../src/ecossistemas/comum.js';
import { coletarSinais } from '../src/sinais.js';
import { PACKAGE_JSON_TESTE, criarProjeto } from './ajuda.js';

test('o detector de placeholder, mock ou fake escrito como regex não é sinal', () => {
  for (const linha of [
    'const PLACEHOLDER = /^(?:path\\/to\\/|your[-_]|<)/i;',
    'export const RE_MOCK = /mock|fake|dummy/;',
    '  /(?<![a-z])(?:placeholder|mock|fake|dummy|stub)/,',
    'if (alvo && !PLACEHOLDER.test(alvo)) usar(alvo);',
    'detalhes.valor = PLACEHOLDER_NPM.test(s);',
  ]) {
    assert.equal(temNomeSuspeitoEmJs(linha), false, linha);
  }
});

test('placeholder, mock e fake usados como dado, texto, comentário ou nome com valor continuam sendo sinal', () => {
  for (const linha of [
    'const PLACEHOLDER = 3;',
    "const texto = 'placeholder';",
    '// placeholder para o valor real',
    'const mockUser = { nome: "Maria" };',
    'export const fake = () => 1;',
    'return { id: 1, nome: "dummy" };',
    "const usuario = criarFake('x');",
    "const rotulo = 'a/mock/b';",
    'const razao = a / mock / b;',
  ]) {
    assert.equal(temNomeSuspeitoEmJs(linha), true, linha);
  }
});

test('regex numa linha que também tem a palavra fora dele continua sendo sinal', () => {
  assert.equal(temNomeSuspeitoEmJs("const r = /abc/.test(x) ? 'dummy' : y;"), true);
  assert.equal(temNomeSuspeitoEmJs("const stubValor = 1; const r = /mock/;"), true);
});

test('nos arquivos de um projeto: o detector não conta, o placeholder de verdade sim, e a contagem cai só pelo ruído', () => {
  const dir = criarProjeto({
    'package.json': PACKAGE_JSON_TESTE,
    'src/detector.js': ['const PLACEHOLDER = /^(?:path\\/to\\/|<)/i;', 'export const ehExemplo = (s) => PLACEHOLDER.test(s);', ''].join('\n'),
    'src/real.js': ["export const usuario = { nome: 'dummy' };", 'export const PLACEHOLDER_DE_PRECO = 0;', ''].join('\n'),
  });
  const { todos } = coletarSinais(dir, ['src/detector.js', 'src/real.js']);
  assert.deepEqual(todos.filter((s) => s.arquivo === 'src/detector.js'), []);
  assert.deepEqual(todos.filter((s) => s.arquivo === 'src/real.js').map((s) => [s.tipo, s.linha]), [['nome-suspeito', 1], ['nome-suspeito', 2]]);
});
