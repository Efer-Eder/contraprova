const test = require('node:test');
const assert = require('node:assert/strict');
const cotacao = require('../src/cotacao.js');
const { precoEmReal } = require('../src/preco.js');

test('converte com a cotação trocada por um valor fixo', async (t) => {
  t.mock.method(cotacao, 'buscarCotacao', async () => 5);
  assert.equal(await precoEmReal(10), 50);
  assert.equal(await precoEmReal(0), 0);
  await assert.rejects(() => precoEmReal(-1), /negativo/);
});
