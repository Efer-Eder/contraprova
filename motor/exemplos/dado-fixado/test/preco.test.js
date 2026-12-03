import test from 'node:test';
import assert from 'node:assert/strict';
import { precoComDesconto } from '../src/preco.js';

test('aplica o desconto', () => {
  assert.equal(precoComDesconto(100, 10), 90);
});
