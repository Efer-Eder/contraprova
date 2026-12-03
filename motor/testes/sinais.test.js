import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { investigar } from '../src/investigar.js';
import { LIMITE_DE_ITENS, LIMITE_POR_ARQUIVO } from '../src/sinais.js';
import { EXEMPLOS, PACKAGE_JSON_TESTE, cli, cliJson, copiarExemplo, criarProjeto } from './ajuda.js';

const sinaisDe = (arquivos) => investigar(criarProjeto({ 'package.json': PACKAGE_JSON_TESTE, ...arquivos })).sinais;
const par = (s) => s.itens.map((i) => `${i.tipo}@${i.arquivo}:${i.linha}`);

test('o exemplo implementacao-incompleta tem os quatro tipos de sinal, com arquivo e linha', () => {
  const s = investigar(path.join(EXEMPLOS, 'implementacao-incompleta')).sinais;
  assert.deepEqual(par(s), [
    'nao-implementado@src/pagamento.js:8',
    'corpo-vazio@src/pagamento.js:11',
    'corpo-vazio@src/pagamento.js:13',
    'marcador@src/pagamento.js:15',
    'nome-suspeito@src/pagamento.js:17',
  ]);
  assert.equal(s.total, 5);
  assert.match(s.natureza, /não verificadas/);
});

test('os exemplos corretos não geram nenhum sinal', () => {
  for (const nome of ['correto', 'teste-fraco', 'teste-ignorado', 'teste-falhando', 'python-unittest']) {
    const s = investigar(path.join(EXEMPLOS, nome)).sinais;
    assert.equal(s.total, 0, `${nome}: ${JSON.stringify(s.itens)}`);
  }
});

test('JavaScript: detecta "not implemented" em inglês e em português, e erros com nome próprio', () => {
  const s = sinaisDe({
    'src/a.js':
      "export function a() { throw new Error('Not implemented'); }\n" +
      'export function b() { throw new Error("não implementado ainda"); }\n' +
      'export function c() { throw new NotImplementedError(); }\n' +
      'export function d() { throw new Error(`a implementar`); }\n',
  });
  assert.deepEqual(par(s), ['nao-implementado@src/a.js:1', 'nao-implementado@src/a.js:2', 'nao-implementado@src/a.js:3', 'nao-implementado@src/a.js:4']);
});

test('JavaScript: funções exportadas vazias (declaração, async e arrow), mas não as com corpo', () => {
  const s = sinaisDe({
    'src/a.js': [
      'export function vazia() {}',
      'export async function vazia2(x, y) {',
      '  // só um comentário',
      '}',
      'export const seta = (x) => {};',
      'export function comCorpo() { return 1; }',
      'export const setaComCorpo = (x) => { return x; };',
      'function internaVazia() {}',
    ].join('\n'),
  });
  assert.deepEqual(par(s), ['corpo-vazio@src/a.js:1', 'corpo-vazio@src/a.js:2', 'corpo-vazio@src/a.js:5']);
});

test('marcadores TODO, FIXME, XXX e HACK só valem em comentário e em maiúsculas', () => {
  const s = sinaisDe({
    'src/a.js': ['// TODO: fazer', '/* FIXME */', '// XXX arrumar', '  * HACK temporário', "const todo = 'todos os itens';", "const a = 1; // todo mundo sabe"].join('\n'),
  });
  assert.deepEqual(par(s), ['marcador@src/a.js:1', 'marcador@src/a.js:2', 'marcador@src/a.js:3', 'marcador@src/a.js:4']);
});

test('máscara de CNPJ com XXX em comentário não é marcador', () => {
  const s = sinaisDe({
    'src/cnpj.ts': [
      "/** Formato 'XX.XXX.XXX/XXXX-XX'. */",
      'export const MASCARA = 1;',
      " * Etapa de **formatação**: devolve 'XX.XXX.XXX/XXXX-XX'.",
      '// XXX.YYY e a/XXX e XXX-1 e XXXX e aXXX',
    ].join('\n'),
    'src/m.py': '# mascara XX.XXX.XXX/XXXX-XX\nx = 1\n',
  });
  assert.equal(s.totais.marcador, 0, JSON.stringify(s.itens));
});

test('marcadores válidos continuam detectados em formas comuns', () => {
  const s = sinaisDe({
    'src/a.js': ['// TODO: algo', '// XXX(nome)', '/* HACK */', '// (FIXME)', 'const x = 1; // TODO'].join('\n'),
    'src/b.py': ['# FIXME algo', 'x = 1  # XXX: depois', '# HACK'].join('\n'),
  });
  assert.deepEqual(par(s), [
    'marcador@src/a.js:1',
    'marcador@src/a.js:2',
    'marcador@src/a.js:3',
    'marcador@src/a.js:4',
    'marcador@src/a.js:5',
    'marcador@src/b.py:1',
    'marcador@src/b.py:2',
    'marcador@src/b.py:3',
  ]);
});

test('palavras placeholder, mock, fake, dummy e stub em código de produção', () => {
  const s = sinaisDe({
    'src/a.js': ["const usuarioFake = {};", "const mockUser = 1;", "return 'dummy';", "const stub = 2;", "const PLACEHOLDER = 3;", "const x = 'texto-placeholder';"].join('\n'),
  });
  assert.equal(s.totais['nome-suspeito'], 6);
});

test('falsos positivos evitados: atributo placeholder, palavras parecidas e funções com corpo', () => {
  const s = sinaisDe({
    'src/a.jsx': [
      'export function Campo() {',
      '  return <input placeholder="Digite o nome" />;',
      '}',
      'const opcoes = { placeholder: "Nome" };',
      'const taco = 1, stubborn = 2, fakir = 3, mockingbird = 4;',
      "const todo = 'tudo';",
      "throw new Error('Algo deu errado');",
    ].join('\n'),
  });
  // "stubborn", "fakir" e "mockingbird" começam com a palavra: o limite documentado é que palavras
  // soltas em minúsculas são sinal; aqui só conferimos que placeholder de formulário e texto comum não são.
  assert.ok(!par(s).some((p) => /:2$|:4$|:6$|:7$/.test(p)), par(s).join(' | '));
});

test('arquivos de teste, mocks, node_modules, exemplos e fixtures são ignorados', () => {
  const s = sinaisDe({
    'test/a.test.js': "// TODO: depois\nconst mock = 1;\nthrow new Error('not implemented');\n",
    'src/__mocks__/api.js': 'export const fake = 1;\n',
    'src/mocks/api.js': 'export const fake = 1;\n',
    'node_modules/pkg/index.js': '// TODO\n',
    'exemplos/a.js': '// TODO\n',
    'fixtures/a.js': '// TODO\n',
    'src/a.d.ts': '// TODO\n',
    'src/ok.js': 'export function ok() {\n  return 1;\n}\n',
  });
  assert.equal(s.total, 0, JSON.stringify(s.itens));
});

test('Python: NotImplementedError, def com pass ou ..., e marcadores', () => {
  const s = sinaisDe({
    'app.py': [
      'def a():',
      '    raise NotImplementedError',
      '',
      'def b(x):',
      '    pass',
      '',
      'def c(x): ...',
      '',
      'async def d(x):',
      '    """Doc."""',
      '    ...',
      '',
      'def e():',
      '    # TODO: fazer',
      '    return 1',
    ].join('\n'),
  });
  assert.deepEqual(par(s), ['nao-implementado@app.py:2', 'corpo-vazio@app.py:4', 'corpo-vazio@app.py:7', 'corpo-vazio@app.py:9', 'marcador@app.py:14']);
});

test('Python: função com corpo, abstractmethod, overload e Protocol não são sinal de corpo vazio', () => {
  const ok = sinaisDe({
    'app.py': [
      'import abc',
      'def a(x):',
      '    return x + 1',
      '',
      'class B(abc.ABC):',
      '    @abc.abstractmethod',
      '    def f(self):',
      '        pass',
      '',
      '    @abc.abstractmethod',
      '    def g(self):',
      '        raise NotImplementedError',
      '',
      'def h(x):',
      '    """Só documentação."""',
      '',
      'class Erro(Exception):',
      '    pass',
    ].join('\n'),
    'proto.py': ['from typing import Protocol', 'class P(Protocol):', '    def m(self) -> int: ...'].join('\n'),
  });
  assert.equal(ok.total, 0, JSON.stringify(ok.itens));
});

test('o limite de itens e o limite por arquivo valem, e os totais contam tudo', () => {
  const muitos = Array.from({ length: 100 }, (_, i) => `// TODO ${i}`).join('\n');
  const s = sinaisDe({ 'src/a.js': muitos });
  assert.equal(s.total, 100);
  assert.equal(s.itens.length, LIMITE_POR_ARQUIVO);
  assert.equal(s.omitidos, 100 - LIMITE_POR_ARQUIVO);

  const varios = {};
  for (let i = 0; i < 20; i++) varios[`src/f${i}.js`] = '// TODO\n// FIXME\n';
  const t = sinaisDe(varios);
  assert.equal(t.total, 40);
  assert.equal(t.itens.length, LIMITE_DE_ITENS);
  assert.equal(t.totais.marcador, 40);
});

test('os sinais aparecem no relatório JSON, no Markdown e no resumo, rotulados como hipótese', () => {
  const dir = copiarExemplo('implementacao-incompleta');
  const r = cliJson(['verificar', dir, '--sem-prova']);
  assert.equal(r.json.investigacao.sinais.total, 5);
  const md = fs.readFileSync(path.join(r.saida, 'relatorio.md'), 'utf8');
  assert.match(md, /## Sinais a investigar/);
  assert.match(md, /src\/pagamento\.js:8/);
  assert.match(md, /não bloqueiam nem aprovam nada/);
  const h = cli(['verificar', dir, '--sem-prova', '--saida', path.join(dir, '..', 'saida-sinais')]);
  assert.match(h.stdout, /Sinais de implementação incompleta ou simulada: 5 \(hipóteses a investigar, não verificadas/);
  assert.match(h.stdout, /src\/pagamento\.js:8/);
});

test('o iniciar também mostra os sinais no resumo', () => {
  const dir = copiarExemplo('implementacao-incompleta');
  const r = cli(['iniciar', dir]);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Sinais de implementação incompleta ou simulada: 5/);
});

// Um sinal sozinho nunca muda a decisão. Aqui o arquivo com os sinais é carregado por um teste e não tem defeito sobrevivente:
// sinal em arquivo que nenhum teste carrega, ou com defeito que sobreviveu, sobe para suspeita (veja independentes.test.js).
const TESTE_QUE_CARREGA_O_EXTRA = "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { pendente } from '../src/extra.js';\n\ntest('extra', () => {\n  assert.equal(pendente(), undefined);\n});\n";

test('os sinais não mudam a decisão: aprovado continua aprovado e bloqueado continua bloqueado', () => {
  const comSinais = copiarExemplo('correto');
  fs.writeFileSync(path.join(comSinais, 'src', 'extra.js'), "// TODO: depois\nexport function pendente() {}\nexport function y() { throw new Error('not implemented'); }\n");
  fs.writeFileSync(path.join(comSinais, 'test', 'extra.test.js'), TESTE_QUE_CARREGA_O_EXTRA);
  const a = cliJson(['verificar', comSinais]);
  assert.equal(a.json.investigacao.sinais.total, 3);
  assert.equal(a.codigo, 0, a.stdout + a.stderr);
  assert.equal(a.json.decisao, 'aprovado');

  const semSinais = copiarExemplo('teste-falhando');
  const b0 = cliJson(['verificar', semSinais, '--sem-prova']);
  fs.writeFileSync(path.join(semSinais, 'src', 'extra.js'), '// FIXME: arrumar\nexport function pendente() {}\n');
  fs.writeFileSync(path.join(semSinais, 'test', 'extra.test.js'), TESTE_QUE_CARREGA_O_EXTRA);
  const b =cliJson(['verificar', semSinais, '--sem-prova']);
  assert.equal(b.json.investigacao.sinais.total, 2);
  assert.equal(b.json.decisao, 'bloqueado');
  assert.equal(b.json.decisao, b0.json.decisao);
  assert.deepEqual(b.json.motivos, b0.json.motivos);
});
