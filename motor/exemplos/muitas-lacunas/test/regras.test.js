import test from 'node:test';
import assert from 'node:assert/strict';
import { soma } from '../src/regras.js';

test('soma', () => {
  assert.equal(soma(1, 2), 3);
});
