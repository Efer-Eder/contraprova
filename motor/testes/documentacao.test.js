// Documentação contra implementação (R8): o README promete script, arquivo ou link que o projeto não tem.
// Divergência é observação (arquivo e linha) e nunca muda a decisão sozinha; README coerente não gera nada.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cli, cliJson, copiarExemplo, criarProjeto, PACKAGE_JSON_TESTE } from './ajuda.js';
import { analisarDocumentacao } from '../src/documentacao.js';

const PJ = JSON.stringify({ name: 'p', private: true, scripts: { test: 'node --test', build: 'echo build', 'build:prod': 'echo prod' } });
const doc = (readme, extras = {}, pj = PJ) => analisarDocumentacao({ dir: criarProjeto({ 'package.json': pj, 'README.md': readme, ...extras }) });
const descricoes = (r) => r.achados.map((a) => `${a.arquivo}:${a.linha}`);

test('npm run de script que existe, npm test e npm install não geram divergência', () => {
  const r = doc('# P\n\n```sh\nnpm install\nnpm test\nnpm run build\nnpm run build:prod\n```\n\nUse `npm run build` e `npm test`.\n');
  assert.deepEqual(r.achados, []);
});

test('npm run de script que não existe é divergência, com arquivo e linha, em bloco e em código na linha', () => {
  const r = doc('# P\n\n```sh\nnpm run lint\npnpm run deploy\n```\n\nRode `npm run e2e` antes.\n');
  assert.deepEqual(descricoes(r), ['README.md:4', 'README.md:5', 'README.md:8']);
  assert.ok(r.achados.every((a) => a.nivel === 'observacao' && a.tipo === 'divergencia-documentacao'));
  assert.match(r.achados[0].descricao, /script "lint"/);
});

test('npm test sem script de teste é divergência; npm start sem script mas com server.js não é', () => {
  const sem = JSON.stringify({ name: 'p', scripts: {} });
  const a = doc('# P\n\n```sh\nnpm test\nnpm start\n```\n', {}, sem);
  assert.deepEqual(descricoes(a), ['README.md:4', 'README.md:5']);
  const b = doc('# P\n\n```sh\nnpm start\n```\n', { 'server.js': '' }, sem);
  assert.deepEqual(b.achados, []);
});

test('sem package.json, npm run é divergência (não há onde o script existir)', () => {
  const dir = criarProjeto({ 'README.md': '# P\n\n```sh\nnpm run build\n```\n' });
  assert.equal(analisarDocumentacao({ dir }).achados.length, 1);
});

test('falso positivo: comando depois de cd, workspaces, --prefix e placeholders não são conferidos', () => {
  const r = doc(
    [
      '# P',
      '',
      '```sh',
      'cd outro && npm run dev',
      '```',
      '',
      '```sh',
      'cd web',
      'npm run start-web',
      'node servidor.js',
      '```',
      '',
      '```sh',
      'npm run build --workspace=pacote',
      'npm --prefix web run dev',
      'npm run <script>',
      'node path/to/arquivo.js',
      'node $HOME/x.js',
      '```',
      '',
    ].join('\n'),
  );
  assert.deepEqual(r.achados, []);
});

test('node e python em bloco de código: arquivo que não existe é divergência, o que existe não, e flags e -m são ignorados', () => {
  const r = doc(
    ['# P', '', '```sh', 'node src/existe.js', 'node src/some.js', 'node --watch src/existe.js', 'python tools/x.py', 'python -m http.server', 'node -e "1"', '$ node ./src/some2.mjs', '```', ''].join('\n'),
    { 'src/existe.js': '' },
  );
  assert.deepEqual(r.achados.map((a) => a.linha), [5, 7, 10]);
  assert.match(r.achados[0].descricao, /"src\/some\.js" não existe/);
});

test('node e python fora de bloco de código não são conferidos (só scripts de npm valem em código na linha)', () => {
  const r = doc('# P\n\nBasta rodar `node src/sumiu.js` ou ler o texto.\n');
  assert.deepEqual(r.achados, []);
});

test('arquivo em pasta de build ou ignorada pelo git é gerado: não é divergência', () => {
  const r = doc('# P\n\n```sh\nnode dist/index.js\nnode build/main.js\n```\n');
  assert.deepEqual(r.achados, []);
});

test('links relativos: o que não existe é divergência; URL, âncora, e-mail, absoluto, código, bloco e arquivo existente não', () => {
  const r = doc(
    [
      '# P',
      '',
      '[existe](docs/uso.md) e [com âncora](docs/uso.md#topo) e [pasta](docs/).',
      '[sumiu](docs/sumiu.md) e ![imagem](img/sumiu.png "título").',
      '[web](https://exemplo.invalido/x) [ancora](#abaixo) [mail](mailto:a@b.c) [abs](/docs/x.md).',
      'Em código `[x](docs/outro-sumiu.md)` não conta.',
      '',
      '```md',
      '[no bloco](docs/bloco-sumiu.md)',
      '```',
      '',
      '[ref]: docs/ref-sumiu.md',
      '[ok]: docs/uso.md',
      '',
    ].join('\n'),
    { 'docs/uso.md': '# Uso\n' },
  );
  assert.deepEqual(r.achados.map((a) => a.linha), [4, 4, 12]);
  assert.match(r.achados[0].descricao, /docs\/sumiu\.md/);
});

test('só os README da raiz são lidos, e README em outro idioma também', () => {
  const dir = criarProjeto({ 'package.json': PJ, 'README.md': '# P\n', 'README.en.md': '# P\n\n```sh\nnpm run sumiu\n```\n', 'docs/README.md': '```sh\nnpm run sumiu\n```\n' });
  const r = analisarDocumentacao({ dir });
  assert.deepEqual(r.arquivosLidos, ['README.en.md', 'README.md']);
  assert.deepEqual(descricoes(r), ['README.en.md:4']);
});

test('exemplo documentacao-divergente: as duas divergências aparecem e a decisão continua aprovada (observação não muda nada)', () => {
  const r = cliJson(['verificar', copiarExemplo('documentacao-divergente')]);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'aprovado');
  assert.deepEqual(r.json.independentes.achados.map((a) => [a.nivel, a.arquivo, a.linha]), [['observacao', 'README.md', 8], ['observacao', 'README.md', 9]]);
  assert.equal(r.json.independentes.suspeitas, 0);
  const texto = cli(['verificar', copiarExemplo('documentacao-divergente')]);
  assert.match(texto.stdout, /divergencia-documentacao/);
  assert.match(texto.stdout, /README\.md:8/);
});

test('o exemplo verificacoes-ok tem README coerente e não gera nenhuma divergência', () => {
  const r = cliJson(['verificar', copiarExemplo('verificacoes-ok'), '--sem-prova']);
  assert.deepEqual(r.json.independentes.achados, []);
});

test('projeto sem README não gera nada e o motor segue em frente', () => {
  const r = cliJson(['verificar', criarProjeto({ 'package.json': PACKAGE_JSON_TESTE, 'a.test.js': "import test from 'node:test';\nimport assert from 'node:assert/strict';\ntest('a', () => assert.equal(1, 1));\n" }), '--sem-prova']);
  assert.deepEqual(r.json.independentes.achados, []);
  assert.deepEqual(r.json.independentes.documentacao.arquivosLidos, []);
});
