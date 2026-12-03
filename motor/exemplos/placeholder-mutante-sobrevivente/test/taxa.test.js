import test from 'node:test';
import assert from 'node:assert/strict';
import { calcularTaxa } from '../src/taxa.js';

test('a taxa é um número', () => {
  assert.equal(typeof calcularTaxa(100), 'number');
});
