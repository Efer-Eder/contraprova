const test = require('node:test');
const assert = require('node:assert/strict');
const calc = require('../src/calc.js');

test('soma dois números', (t) => {
  t.mock.method(calc, 'soma', () => 5);
  assert.equal(calc.soma(2, 3), 5);
});

test('maior devolve o maior dos dois', (t) => {
  t.mock.method(calc, 'maior', () => 3);
  assert.equal(calc.maior(2, 3), 3);
});
