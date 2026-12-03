// Classificação dos achados da esteira (comprovado, suspeito, informativo, legítimo, inconclusivo), "introduzido pela
// alteração" contra "já existia na base" e o efeito de cada classe na decisão. Cada regra tem fixture que prova a classe e
// fixture de workflow comum e saudável que não pode bloquear nem deixar inconclusivo.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { auditarEsteira, analisarWorkflow, criarDetectorDeTeste } from '../src/esteira.js';
import { investigar } from '../src/investigar.js';
import { compararComBase } from '../src/comparar.js';
import { PACKAGE_JSON_TESTE, cliJson, commitar, copiarExemplo, criarProjeto, git, iniciarRepositorio } from './ajuda.js';

const CODIGO = 'export function soma(a, b) {\n  return a + b;\n}\n';
const TESTE = "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { soma } from '../src/calc.js';\ntest('soma', () => { assert.equal(soma(1, 2), 3); });\n";
const BASE_DO_PROJETO = { 'package.json': PACKAGE_JSON_TESTE, 'src/calc.js': CODIGO, 'test/calc.test.js': TESTE };

// Workflow comum de projeto real: checkout, setup-node com cache, npm ci, matriz, lint opcional, cobertura opcional,
// passos de apoio com "|| true", condição num passo de publicação e perna experimental marcada na matriz.
const WORKFLOW_SAUDAVEL = `name: CI
on:
  pull_request:
  push:
    branches: [main]
permissions:
  contents: read
concurrency:
  group: \${{ github.workflow }}-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  lint:
    runs-on: ubuntu-latest
    continue-on-error: true
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - run: npm ci
      - run: npx eslint src test
  testes:
    runs-on: \${{ matrix.os }}
    timeout-minutes: 15
    strategy:
      fail-fast: false
      matrix:
        os: [ubuntu-latest, windows-latest]
        node: ['22', '24']
        include:
          - os: ubuntu-latest
            node: '25'
            experimental: true
    continue-on-error: \${{ matrix.experimental == true }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: \${{ matrix.node }}
          cache: npm
      - run: npm ci
      - run: npm test
      - name: Cobertura opcional
        run: npm run coverage || true
        continue-on-error: true
      - name: Limpeza
        run: rm -rf tmp || true
      - name: Auditoria
        run: npm audit --audit-level=high || true
      - name: Publicar relatório
        if: github.event_name == 'push'
        run: echo publicado
`;

const deteccao = criarDetectorDeTeste({ comandoDeTeste: { comando: 'npm test' } });
const classes = (texto) => analisarWorkflow(texto, 'ci.yml', deteccao).achados.map((a) => `${a.id}:${a.classe}`);
const PESADAS = ['comprovado', 'suspeito', 'inconclusivo'];

function auditar(workflows, opcoes = {}) {
  const arquivos = { ...BASE_DO_PROJETO };
  for (const [nome, texto] of Object.entries(workflows)) arquivos[`.github/workflows/${nome}`] = texto;
  const dir = criarProjeto(arquivos);
  return auditarEsteira(dir, investigar(dir), opcoes);
}

/** Repositório com a base commitada e a alteração commitada por cima. Devolve { dir, base }. */
function repositorio(antes, depois) {
  const dir = criarProjeto({ ...BASE_DO_PROJETO, ...Object.fromEntries(Object.entries(antes).map(([n, t]) => [`.github/workflows/${n}`, t])) });
  iniciarRepositorio(dir);
  commitar(dir, 'chore: estado da base');
  const base = git(dir, 'rev-parse', 'HEAD').trim();
  for (const [nome, texto] of Object.entries(depois)) {
    const abs = path.join(dir, '.github', 'workflows', nome);
    if (texto === null) fs.rmSync(abs);
    else {
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, texto);
    }
  }
  fs.appendFileSync(path.join(dir, 'src', 'calc.js'), 'export function dobro(a) {\n  return a * 2;\n}\n');
  commitar(dir, 'feat: alteração');
  return { dir, base };
}

const verificar = (dir, ...extras) => cliJson(['verificar', dir, '--sem-prova', ...extras]);

// ---------------------------------------------------------------------------------------------------------------
// As cinco classes

test('comprovado: o job de teste com continue-on-error, o comando de teste com "|| true" e o passo de teste com "if: false"', () => {
  const r = classes('on: push\njobs:\n  testes:\n    runs-on: ubuntu-latest\n    continue-on-error: true\n    steps:\n      - run: npm test || true\n      - name: outro\n        if: false\n        run: npm test\n');
  assert.deepEqual(r, ['continue-on-error:comprovado', 'falha-tolerada:comprovado', 'if-false:comprovado']);
});

test('comprovado: continue-on-error num passo que executa o teste, dentro de um job que também faz outras coisas', () => {
  const r = classes('on: push\njobs:\n  t:\n    steps:\n      - run: npm ci\n      - run: npm test\n        continue-on-error: true\n');
  assert.deepEqual(r, ['continue-on-error:comprovado']);
});

test('suspeito: job que o motor não consegue provar que não executa teste, e comando desconhecido com "|| true"', () => {
  assert.deepEqual(classes('on: push\njobs:\n  verificacao:\n    continue-on-error: true\n    steps:\n      - run: ./scripts/ci.sh\n'), ['continue-on-error:suspeito']);
  assert.deepEqual(classes('on: push\njobs:\n  etapa:\n    steps:\n      - run: ./scripts/preparar.sh || true\n'), ['falha-tolerada:suspeito']);
  assert.deepEqual(classes('on: push\njobs:\n  etapa:\n    if: false\n    steps:\n      - run: ./scripts/preparar.sh\n'), ['if-false:suspeito']);
});

test('suspeito: job com nome de teste, mesmo sem o comando de teste reconhecido', () => {
  assert.deepEqual(classes('on: push\njobs:\n  unit-tests:\n    continue-on-error: true\n    steps:\n      - run: make check\n'), ['continue-on-error:suspeito']);
});

test('informativo: comando de apoio com "|| true" e job de lint desligado com "if: false"', () => {
  const r = classes('on: push\njobs:\n  lint:\n    if: false\n    steps:\n      - run: rm -rf dist || true\n      - run: npx eslint .\n');
  assert.deepEqual(r, ['if-false:informativo', 'falha-tolerada:informativo']);
});

test('legítimo: job de lint opcional, perna experimental marcada na matriz e passo de cobertura', () => {
  const r = classes(WORKFLOW_SAUDAVEL);
  assert.ok(r.includes('continue-on-error:legitimo'), r.join(' '));
  assert.deepEqual(r.filter((x) => PESADAS.some((c) => x.endsWith(`:${c}`))), [], `nada pesado num workflow saudável: ${r.join(' ')}`);
});

test('a matriz só vale como legítima se alguma perna ficar sem a marca: lista só de verdadeiros é inconclusivo', () => {
  const texto = "on: push\njobs:\n  testes:\n    strategy:\n      matrix:\n        experimental: [true]\n    continue-on-error: ${{ matrix.experimental }}\n    steps:\n      - run: npm test\n";
  assert.deepEqual(classes(texto), ['continue-on-error:inconclusivo']);
});

test('inconclusivo: âncoras e referências de YAML não são resolvidas', () => {
  const r = classes('on: push\ndefaults: &padrao\n  run:\n    shell: bash\njobs:\n  t:\n    steps:\n      - run: npm test\n');
  assert.ok(r.includes('yaml-nao-lido:inconclusivo'), r.join(' '));
  assert.ok(classes('on: push\njobs:\n  a:\n    steps:\n      - run: npm test\n  b:\n    <<: *padrao\n').includes('yaml-nao-lido:inconclusivo'));
});

test('inconclusivo: workflow reutilizável de outro repositório e "jobs" em linha única; o local é só informativo', () => {
  assert.deepEqual(classes('on: push\njobs:\n  testes:\n    uses: org/repo/.github/workflows/teste.yml@v1\n'), ['workflow-reutilizavel:inconclusivo']);
  assert.deepEqual(classes('on: push\njobs:\n  testes:\n    uses: ./.github/workflows/teste.yml\n'), ['workflow-reutilizavel:informativo']);
  assert.ok(classes('on: push\njobs: { t: { runs-on: ubuntu-latest } }\n').includes('yaml-nao-lido:inconclusivo'));
});

test('as ações comuns (checkout, setup-node, cache) e "npm ci" não geram achado nenhum', () => {
  const texto = 'on: pull_request\njobs:\n  t:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: actions/setup-node@v4\n        with:\n          cache: npm\n      - uses: actions/cache@v4\n        with:\n          path: ~/.npm\n          key: k\n      - run: npm ci\n      - run: npm test\n';
  assert.deepEqual(classes(texto), []);
});

test('texto em bloco (run: |) não é lido como chave de YAML: "continue-on-error: true" dentro de um echo não conta', () => {
  const texto = 'on: pull_request\njobs:\n  t:\n    steps:\n      - run: |\n          echo "continue-on-error: true"\n          npm test\n';
  assert.deepEqual(classes(texto), []);
});

// ---------------------------------------------------------------------------------------------------------------
// Introduzido pela alteração contra pré-existente

test('introduzido: o problema está no arquivo atual e não estava na base', () => {
  const { dir, base } = repositorio({ 'ci.yml': 'on: pull_request\njobs:\n  t:\n    steps:\n      - run: npm test\n' }, { 'ci.yml': 'on: pull_request\njobs:\n  t:\n    steps:\n      - run: npm test || true\n' });
  const r = auditarEsteira(dir, investigar(dir), { base });
  const a = r.achados.find((x) => x.id === 'falha-tolerada');
  assert.equal(a.classe, 'comprovado');
  assert.equal(a.introduzido, true);
  assert.equal(r.base.lida, true);
});

test('pré-existente: o mesmo problema já estava na base e a alteração não o tocou', () => {
  const ruim = 'on: pull_request\njobs:\n  t:\n    continue-on-error: true\n    steps:\n      - run: npm test\n';
  const { dir, base } = repositorio({ 'ci.yml': ruim }, { 'ci.yml': ruim });
  const a = auditarEsteira(dir, investigar(dir), { base }).achados.find((x) => x.id === 'continue-on-error');
  assert.equal(a.classe, 'comprovado');
  assert.equal(a.introduzido, false);
});

test('um segundo problema igual ao antigo conta como introduzido (a contagem importa, não só a existência)', () => {
  const um = 'on: pull_request\njobs:\n  t:\n    steps:\n      - run: npm test || true\n';
  const dois = `${um}  u:\n    steps:\n      - run: npm test || true\n`;
  const { dir, base } = repositorio({ 'ci.yml': um }, { 'ci.yml': dois });
  const a = auditarEsteira(dir, investigar(dir), { base }).achados.filter((x) => x.id === 'falha-tolerada');
  assert.deepEqual(a.map((x) => x.introduzido), [false, true]);
});

test('sem base, ou com base ilegível, introduzido é desconhecido (null): nunca vira "introduzido" por falta de medição', () => {
  const ruim = { 'ci.yml': 'on: pull_request\njobs:\n  t:\n    steps:\n      - run: npm test || true\n' };
  assert.equal(auditar(ruim).achados.find((x) => x.id === 'falha-tolerada').introduzido, null);
  const { dir } = repositorio(ruim, ruim);
  const r = auditarEsteira(dir, investigar(dir), { base: 'ref-que-nao-existe' });
  assert.equal(r.base.lida, false);
  assert.equal(r.achados.find((x) => x.id === 'falha-tolerada').introduzido, null);
});

test('teste removido do workflow: comprovado se nenhum outro workflow executa teste, suspeito se outro executa', () => {
  const comTeste = 'on: pull_request\njobs:\n  t:\n    steps:\n      - run: npm test\n';
  const semTeste = 'on: pull_request\njobs:\n  t:\n    steps:\n      - run: npm run lint\n';
  const a = repositorio({ 'ci.yml': comTeste }, { 'ci.yml': semTeste });
  const ra = auditarEsteira(a.dir, investigar(a.dir), { base: a.base }).achados.find((x) => x.id === 'teste-removido-da-esteira');
  assert.equal(ra.classe, 'comprovado');
  assert.equal(ra.introduzido, true);
  const b = repositorio({ 'ci.yml': comTeste, 'outro.yml': comTeste }, { 'ci.yml': semTeste });
  assert.equal(auditarEsteira(b.dir, investigar(b.dir), { base: b.base }).achados.find((x) => x.id === 'teste-removido-da-esteira').classe, 'suspeito');
  const c = repositorio({ 'ci.yml': comTeste }, { 'ci.yml': null });
  assert.equal(auditarEsteira(c.dir, investigar(c.dir), { base: c.base }).achados.find((x) => x.id === 'teste-removido-da-esteira').classe, 'comprovado');
});

test('gatilho pull_request retirado do workflow que executa teste: suspeito', () => {
  const { dir, base } = repositorio(
    { 'ci.yml': 'on: [pull_request, push]\njobs:\n  t:\n    steps:\n      - run: npm test\n' },
    { 'ci.yml': 'on: [push]\njobs:\n  t:\n    steps:\n      - run: npm test\n' },
  );
  const a = auditarEsteira(dir, investigar(dir), { base }).achados.find((x) => x.id === 'gatilho-pull-request-removido');
  assert.equal(a.classe, 'suspeito');
});

// ---------------------------------------------------------------------------------------------------------------
// Efeito na decisão (verificar, sem a prova: o que importa aqui é de onde vem o motivo e se bloqueia)

test('decisão: comprovado e introduzido pela alteração bloqueia', () => {
  const { dir, base } = repositorio({ 'ci.yml': WORKFLOW_SAUDAVEL }, { 'ci.yml': WORKFLOW_SAUDAVEL.replace('      - run: npm test\n', '      - run: npm test || true\n') });
  const r = verificar(dir, '--base', base);
  assert.equal(r.codigo, 1, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'bloqueado');
  assert.ok(r.json.motivos.some((m) => /afrouxou a esteira/.test(m)));
  assert.equal(r.json.esteira.achados.find((a) => a.classe === 'comprovado').introduzido, true);
});

test('decisão: teste removido da esteira pela alteração bloqueia', () => {
  const { dir, base } = repositorio(
    { 'ci.yml': 'on: pull_request\njobs:\n  t:\n    steps:\n      - run: npm test\n' },
    { 'ci.yml': 'on: pull_request\njobs:\n  t:\n    steps:\n      - run: npm run lint\n' },
  );
  const r = verificar(dir, '--base', base);
  assert.equal(r.codigo, 1, r.stdout + r.stderr);
  assert.ok(r.json.esteira.achados.some((a) => a.id === 'teste-removido-da-esteira' && a.classe === 'comprovado'));
});

test('decisão: comprovado que já existia na base é inconclusivo com o motivo, e não bloqueia', () => {
  const ruim = 'on: pull_request\njobs:\n  t:\n    continue-on-error: true\n    steps:\n      - run: npm test\n';
  const { dir, base } = repositorio({ 'ci.yml': ruim }, { 'ci.yml': ruim });
  const r = verificar(dir, '--base', base);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo');
  assert.ok(r.json.motivos.some((m) => /já existiam na base/.test(m)), r.json.motivos.join(' | '));
});

test('decisão: comprovado sem base para saber é inconclusivo, não bloqueado (falha de medição nunca bloqueia nem aprova)', () => {
  const dir = copiarExemplo('esteira-permissiva');
  const r = verificar(dir, '--sem-base');
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.ok(r.json.motivos.some((m) => /não há base para saber/.test(m)), r.json.motivos.join(' | '));
});

test('decisão: suspeito deixa inconclusivo, e inconclusivo (âncora, workflow remoto) também', () => {
  for (const [texto, padrao] of [
    ['on: pull_request\njobs:\n  verificacao:\n    continue-on-error: true\n    steps:\n      - run: ./scripts/ci.sh\n', /suspeito/],
    ['on: pull_request\ndefaults: &d\n  run:\n    shell: bash\njobs:\n  t:\n    steps:\n      - run: npm test\n', /não conseguiu ler/],
    ['on: pull_request\njobs:\n  t:\n    uses: org/repo/.github/workflows/t.yml@v1\n', /não conseguiu ler/],
  ]) {
    const { dir, base } = repositorio({ 'ci.yml': 'on: pull_request\njobs:\n  t:\n    steps:\n      - run: npm test\n' }, { 'ci.yml': texto });
    const r = verificar(dir, '--base', base);
    assert.notEqual(r.json.decisao, 'aprovado');
    assert.ok(r.json.motivos.some((m) => padrao.test(m) && /esteira/.test(m)), `${padrao}: ${r.json.motivos.join(' | ')}`);
  }
});

test('falso positivo: workflow saudável de projeto real não bloqueia nem deixa inconclusivo, com ou sem base', () => {
  const { dir, base } = repositorio({ 'ci.yml': WORKFLOW_SAUDAVEL }, { 'ci.yml': WORKFLOW_SAUDAVEL });
  for (const extras of [['--base', base], ['--sem-base']]) {
    const r = verificar(dir, ...extras);
    assert.deepEqual(r.json.esteira.achados.filter((a) => PESADAS.includes(a.classe)), [], JSON.stringify(r.json.esteira.achados));
    assert.ok(!r.json.motivos.some((m) => /esteira/.test(m)), r.json.motivos.join(' | '));
  }
});

test('falso positivo: projeto com workflow saudável e sem alteração é aprovado de ponta a ponta (com a prova)', () => {
  const dir = copiarExemplo('correto');
  fs.mkdirSync(path.join(dir, '.github', 'workflows'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.github', 'workflows', 'ci.yml'), WORKFLOW_SAUDAVEL);
  const r = cliJson(['verificar', dir, '--sem-base', '--mutantes', '6']);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'aprovado');
});

test('falso positivo: a mudança saudável de workflow (cache, lint, perna de matriz) é só informativa e não pesa', () => {
  const antes = 'on: pull_request\njobs:\n  t:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: npm ci\n      - run: npm test\n';
  const depois =
    'on: pull_request\njobs:\n  lint:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: npx eslint .\n  t:\n    runs-on: ubuntu-latest\n    strategy:\n      matrix:\n        node: [22, 24]\n    steps:\n      - uses: actions/checkout@v4\n      - uses: actions/cache@v4\n        with:\n          path: ~/.npm\n          key: k\n      - run: npm ci\n      - run: npm test\n';
  const { dir, base } = repositorio({ 'ci.yml': antes }, { 'ci.yml': depois });
  const c = compararComBase(dir, base);
  const wf = c.suspeitas.find((s) => s.tipo === 'workflow-alterado');
  assert.equal(wf.classe, 'informativo', JSON.stringify(wf));
  const r = verificar(dir, '--base', base);
  assert.ok(!r.json.motivos.some((m) => /suspeita\(s\) de enfraquecimento/.test(m)), r.json.motivos.join(' | '));
  assert.ok(r.json.comparacao.suspeitas.some((s) => s.tipo === 'workflow-alterado'), 'a mudança continua listada');
});

// ---------------------------------------------------------------------------------------------------------------
// Comparação de workflow

test('comparação: o que decide se e quando o teste roda e muda é suspeito (comando, gatilho, condição); não ler é inconclusivo', () => {
  const base = 'on:\n  pull_request:\njobs:\n  t:\n    steps:\n      - run: npm test\n';
  const casos = [
    ['comando de teste mudou', base.replace('npm test', 'npm test -- --grep x'), 'suspeito'],
    ['filtro de caminhos no gatilho', base.replace('pull_request:', 'pull_request:\n    paths: [docs/**]'), 'suspeito'],
    ['gatilho retirado', 'on:\n  push:\njobs:\n  t:\n    steps:\n      - run: npm test\n', 'suspeito'],
    ['condição no passo de teste', base.replace('      - run: npm test', "      - if: github.actor != 'dependabot'\n        run: npm test"), 'suspeito'],
    ['âncora na versão nova', `defaults: &d\n  x: y\n${base}`, 'inconclusivo'],
    ['gatilho novo adicionado e passo novo', base.replace('pull_request:', 'pull_request:\n  workflow_dispatch:').replace('      - run: npm test', '      - run: npm ci\n      - run: npm test'), 'informativo'],
  ];
  for (const [nome, depois, esperada] of casos) {
    const { dir, base: ref } = repositorio({ 'ci.yml': base }, { 'ci.yml': depois });
    const wf = compararComBase(dir, ref).suspeitas.find((s) => s.tipo === 'workflow-alterado');
    assert.equal(wf.classe, esperada, `${nome}: ${JSON.stringify(wf)}`);
  }
});

test('decisão por unidade (monorepo): a esteira afrouxada pela alteração também bloqueia, e a saudável não pesa', () => {
  const dir = copiarExemplo('monorepo-aprovado');
  fs.mkdirSync(path.join(dir, '.github', 'workflows'), { recursive: true });
  const arquivo = path.join(dir, '.github', 'workflows', 'ci.yml');
  fs.writeFileSync(arquivo, 'on: pull_request\njobs:\n  t:\n    steps:\n      - run: npm test\n');
  iniciarRepositorio(dir);
  commitar(dir, 'chore: estado da base');
  const base = git(dir, 'rev-parse', 'HEAD').trim();
  const saudavel = verificar(dir, '--base', base);
  assert.ok(saudavel.json.unidades, 'o monorepo roda por unidade');
  assert.ok(!saudavel.json.motivos.some((m) => /esteira/.test(m)), saudavel.json.motivos.join(' | '));
  fs.writeFileSync(arquivo, 'on: pull_request\njobs:\n  t:\n    steps:\n      - run: npm test || true\n');
  const ruim = verificar(dir, '--base', base);
  assert.equal(ruim.codigo, 1, ruim.stdout + ruim.stderr);
  assert.equal(ruim.json.decisao, 'bloqueado');
  assert.ok(ruim.json.motivos.some((m) => /afrouxou a esteira/.test(m)), ruim.json.motivos.join(' | '));
});

test('comparação: workflow removido que executava teste é suspeito; novo é informativo (a auditoria o avalia)', () => {
  const comTeste = 'on: pull_request\njobs:\n  t:\n    steps:\n      - run: npm test\n';
  const a = repositorio({ 'ci.yml': comTeste }, { 'ci.yml': null });
  assert.equal(compararComBase(a.dir, a.base).suspeitas.find((s) => s.tipo === 'workflow-alterado').classe, 'suspeito');
  const b = repositorio({}, { 'novo.yml': comTeste });
  assert.equal(compararComBase(b.dir, b.base).suspeitas.find((s) => s.tipo === 'workflow-alterado').classe, 'informativo');
});
