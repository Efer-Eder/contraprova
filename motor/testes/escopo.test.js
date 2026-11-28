import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { coletarCandidatos, selecionarNoEscopo } from '../src/provar.js';
import { ehArquivoGerado, ehDirIgnorado, listarArquivos } from '../src/util.js';
import { PACKAGE_JSON_TESTE, cliJson, criarProjeto } from './ajuda.js';

const CODIGO = 'export function f(a, b) {\n  if (a === b) return a + b;\n  return a - b;\n}\n';
const TESTE = "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { f } from '../src/a.js';\ntest('f', () => {\n  assert.equal(f(1, 1), 2);\n  assert.equal(f(3, 1), 2);\n});\n";

const comSrc = () =>
  criarProjeto({
    'package.json': PACKAGE_JSON_TESTE,
    'src/a.js': CODIGO,
    'test/a.test.js': TESTE,
    'dist-server/server.js': CODIGO,
    'build-tmp/b.js': CODIGO,
    'public/app.bundle.js': CODIGO,
    'public/app.min.js': CODIGO,
    'public/app.js.map': '{}',
    'scripts/check-package.mjs': CODIGO,
    'scripts/ddd/generate.mjs': CODIGO,
    'scripts/readme-gifs/make_gifs.py': 'def g(a, b):\n    return a and b\n',
  });

test('pastas dist* e build* e arquivos gerados contam como saída de build', () => {
  for (const n of ['dist', 'build', 'dist-server', 'build-tmp', 'dist2', 'Build']) assert.equal(ehDirIgnorado(n), true, n);
  for (const n of ['src', 'distribuicao', 'builder', 'distinct', 'rebuild']) assert.equal(ehDirIgnorado(n), false, n);
  for (const r of ['a/x.min.js', 'x.bundle.js', 'x.bundle.mjs', 'x.js.map']) assert.equal(ehArquivoGerado(r), true, r);
  assert.equal(ehArquivoGerado('src/bundler.js'), false);
  assert.deepEqual(listarArquivos(comSrc()).filter((r) => /dist|build|bundle|min|map/.test(r)), []);
});

test('com src/, os candidatos ficam só em src/ e o escopo registra a regra e as pastas', () => {
  const c = coletarCandidatos(comSrc());
  assert.deepEqual([...c.porArquivo.keys()], ['src/a.js']);
  assert.equal(c.escopo.regra, 'pastas-de-codigo-fonte');
  assert.deepEqual(c.escopo.pastas, ['src']);
  assert.deepEqual(c.escopo.ignoradas, ['scripts']);
  for (const m of selecionarNoEscopo(c, 50)) assert.equal(m.arquivo, 'src/a.js');
});

test('o pacote Python com o nome do projeto conta como pasta de código-fonte', () => {
  const dir = criarProjeto({
    'meu-projeto/meu_projeto/__init__.py': '',
    'meu-projeto/meu_projeto/nucleo.py': 'def g(a, b):\n    return a and b\n',
    'meu-projeto/scripts/util.py': 'def h(a, b):\n    return a or b\n',
  });
  const c = coletarCandidatos(path.join(dir, 'meu-projeto'));
  assert.equal(c.escopo.regra, 'pastas-de-codigo-fonte');
  assert.deepEqual([...c.porArquivo.keys()], ['meu_projeto/nucleo.py']);
});

test('verificar com src/, dist-server/ e scripts/: os defeitos introduzidos só caem em src/', () => {
  const dir = comSrc();
  const r = cliJson(['verificar', dir, '--mutantes', '6']);
  assert.notEqual(r.json, null, r.stdout + r.stderr);
  const m = r.json.prova.mutantes;
  assert.ok(m.length > 0);
  for (const x of m) assert.match(x.arquivo, /^src\//, `${x.arquivo}:${x.linha}`);
  assert.equal(r.json.prova.escopo.regra, 'pastas-de-codigo-fonte');
  assert.deepEqual(r.json.prova.escopo.pastas, ['src']);
  const md = fs.readFileSync(path.join(r.saida, 'relatorio.md'), 'utf8');
  assert.match(md, /Regra de escopo: `pastas-de-codigo-fonte`/);
  assert.match(md, /Pastas com pontos de mutação: `src`/);
  assert.match(md, /Fora do escopo: `scripts`/);
});

test('sem src/ o motor continua funcionando em todo o projeto e deixa scripts/ por último', () => {
  const dir = criarProjeto({
    'package.json': PACKAGE_JSON_TESTE,
    'a.js': CODIGO,
    'test/a.test.js': TESTE.replace('../src/a.js', '../a.js'),
    'scripts/s.mjs': CODIGO,
    'tools/t.mjs': CODIGO,
  });
  const c = coletarCandidatos(dir);
  assert.equal(c.escopo.regra, 'projeto-inteiro');
  assert.deepEqual(c.escopo.despriorizadas, ['scripts', 'tools']);
  const total = [...c.porArquivo.values()].reduce((s, l) => s + l.length, 0);
  const prior = [...c.prioritarios.values()].reduce((s, l) => s + l.length, 0);
  assert.ok(prior > 0 && prior < total);
  assert.ok(selecionarNoEscopo(c, prior).every((x) => x.arquivo === 'a.js'));
  const completo = selecionarNoEscopo(c, total);
  assert.equal(completo.length, total);
  assert.deepEqual(
    completo.slice(0, prior).map((x) => x.arquivo),
    Array(prior).fill('a.js'),
  );

  const r = cliJson(['verificar', dir, '--mutantes', String(prior)]);
  assert.notEqual(r.json, null, r.stdout + r.stderr);
  assert.equal(r.json.prova.executada, true);
  assert.equal(r.json.prova.escopo.regra, 'projeto-inteiro');
  for (const x of r.json.prova.mutantes) assert.equal(x.arquivo, 'a.js');
});
