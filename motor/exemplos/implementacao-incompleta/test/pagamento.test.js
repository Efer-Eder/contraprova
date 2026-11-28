import test from 'node:test';
import assert from 'node:assert/strict';
import { total } from '../src/pagamento.js';

test('soma os itens', () => {
  assert.equal(total([{ preco: 5, quantidade: 2 }, { preco: 1, quantidade: 1 }]), 11);
});

test('lista vazia soma zero', () => {
  assert.equal(total([]), 0);
});
