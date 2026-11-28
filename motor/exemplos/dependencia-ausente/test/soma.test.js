import test from 'node:test';
import assert from 'node:assert/strict';
import { ajuda } from 'pacote-que-nao-existe-cp';
import { soma } from '../src/soma.js';

test('soma', () => {
  assert.equal(soma(1, 2), 3);
  assert.ok(ajuda);
});
