import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { soma } from '../src/soma.js';

test('soma', () => {
  assert.equal(soma(1, 2), 3);
});

test('a variavel do usuario nao chega ao teste', () => {
  assert.equal(process.env.CP_SEGREDO_DE_TESTE, undefined);
});

test('o .env nao vai para a copia da prova', () => {
  if (process.cwd().includes('contraprova-')) assert.equal(fs.existsSync('.env'), false);
});
