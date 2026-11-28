import test from 'node:test';
import assert from 'node:assert/strict';
import { conta } from '../src/conta.js';

test('conta devolve um numero', () => {
  assert.strictEqual(typeof conta(3), 'number');
});
