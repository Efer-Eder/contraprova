import test from 'node:test';
import assert from 'node:assert/strict';
import { soma } from '../src/soma.js';

test('soma', () => {
  assert.equal(soma(2, 3), 5);
});
