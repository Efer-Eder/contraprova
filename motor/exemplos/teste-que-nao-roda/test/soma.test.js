import test from 'node:test';
import assert from 'node:assert/strict';
import { soma } from '../src/soma.js';

test('soma dois numeros', () => {
  assert.strictEqual(soma(2, 2), 4);
});
