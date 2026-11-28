import test from 'node:test';
import assert from 'node:assert/strict';
import { carregar } from '../src/carregar.js';
import { soma } from '../src/soma.js';

test('carrega o plugin pelo nome', async () => {
  assert.equal(await carregar('a'), 1);
});

test('soma', () => {
  assert.equal(soma(2, 3), 5);
});
