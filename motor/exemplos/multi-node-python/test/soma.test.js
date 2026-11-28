import test from 'node:test';
import assert from 'node:assert/strict';
import { maior, soma } from '../src/soma.js';

test('soma', () => {
  assert.equal(soma(2, 3), 5);
});

test('maior', () => {
  assert.equal(maior(3, 2), 3);
  assert.equal(maior(2, 3), 3);
});
