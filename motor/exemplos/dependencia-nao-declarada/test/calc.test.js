import test from 'node:test';
import assert from 'node:assert/strict';
import { maior, soma } from '../src/calc.js';

test('soma dois números', () => {
  assert.equal(soma(2, 3), 5);
  assert.equal(soma(-1, 1), 0);
});

test('maior devolve o maior dos dois', () => {
  assert.equal(maior(3, 2), 3);
  assert.equal(maior(2, 3), 3);
  assert.equal(maior(-1, -5), -1);
});
