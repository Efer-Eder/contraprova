import test from 'node:test';
import assert from 'node:assert/strict';
import { soma } from '../src/soma.js';

test('soma', () => {
  assert.equal(soma(1, 2), 3);
});

test('depende do caminho da pasta, nao do codigo', () => {
  assert.ok(!process.cwd().includes('contraprova-'), 'a pasta de trabalho tem o prefixo da pasta temporaria do motor');
});
