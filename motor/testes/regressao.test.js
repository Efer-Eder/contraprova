// Regressão da integridade da decisão (cenários R1 a R9 e regras 6, 7 e 9). Cada teste roda o CLI de verdade.
// Os exemplos usados estão em motor/exemplos e cada um tem um LEIAME.md com o defeito proposital.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { listarArquivos } from '../src/util.js';
import { coletarCandidatos } from '../src/provar.js';
import { PACKAGE_JSON_TESTE, cliJson, commitar, copiarExemplo, criarProjeto, iniciarRepositorio, pythonExiste } from './ajuda.js';

const FRASE_DE_APROVADO =
  'Aprovado significa que, no que foi executado, nenhuma evidência contrária foi encontrada. Não é garantia de ausência de bugs.';

const TESTE_SOMA = (extra = '') =>
  "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport fs from 'node:fs';\nimport { soma } from '../src/soma.js';\n\n" +
  `test('soma', () => {\n  assert.equal(soma(1, 2), 3);\n});\n${extra}`;

function projetoSoma(extra = '', arquivos = {}) {
  return criarProjeto({
    'package.json': PACKAGE_JSON_TESTE,
    'src/soma.js': 'export function soma(a, b) {\n  return a + b;\n}\n',
    'test/soma.test.js': TESTE_SOMA(extra),
    ...arquivos,
  });
}

function pytestExiste() {
  if (!pythonExiste()) return false;
  for (const nome of ['python', 'python3']) {
    const r = spawnSync(nome, ['-m', 'pytest', '--version'], { windowsHide: true });
    if (!r.error && r.status === 0) return true;
  }
  return false;
}

const todosOsMotivos = (r) => r.json.motivos.join('\n');

test('R1: o comando de teste não roda os testes; com --sem-prova a decisão é inconclusiva (verificação parcial)', () => {
  const dir = copiarExemplo('teste-que-nao-roda');
  const r = cliJson(['verificar', dir, '--sem-prova']);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo');
  assert.match(todosOsMotivos(r), /a eficácia não foi verificada \(verificação parcial\)/);
});

test('R1: com a prova ligada, o mesmo projeto também não é aprovado', () => {
  const r = cliJson(['verificar', copiarExemplo('teste-que-nao-roda')]);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo');
});

test('--sem-prova nunca aprova, nem num projeto correto', () => {
  const r = cliJson(['verificar', copiarExemplo('correto'), '--sem-prova']);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo');
  assert.equal(r.json.prova.desligada, true);
});

test('R2: tempo esgotado não conta como defeito detectado e o sobrevivente impede a aprovação', () => {
  const r = cliJson(['verificar', copiarExemplo('laco-infinito'), '--mutantes', '4', '--tempo-limite', '5']);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo');
  const s = r.json.prova.resumo;
  assert.equal(s.detectados, 0);
  assert.equal(s.tempoEsgotado, 1);
  assert.equal(s.naoDetectados, 1);
  const md = fs.readFileSync(path.join(r.saida, 'relatorio.md'), 'utf8');
  assert.match(md, /possível defeito detectado por travamento, não comprovado/);
  assert.match(md, /src\/conta\.js:3/);
});

test('R3: poucos defeitos detectados e vários sobreviventes: inconclusivo, com os sobreviventes listados', () => {
  const r = cliJson(['verificar', copiarExemplo('muitas-lacunas')]);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo');
  const s = r.json.prova.resumo;
  assert.equal(s.detectados, 1);
  assert.equal(s.naoDetectados, 3);
  assert.match(todosOsMotivos(r), /3 defeito\(s\) introduzido\(s\) sobreviveram/);
  const md = fs.readFileSync(path.join(r.saida, 'relatorio.md'), 'utf8');
  assert.match(md, /src\/regras\.js:16/);
});

test('R4: defeito que quebra a importação é inválido, não conta como detectado', () => {
  const r = cliJson(['verificar', copiarExemplo('defeito-quebra-importacao')]);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'aprovado');
  const porArquivo = (nome) => r.json.prova.mutantes.filter((m) => m.arquivo === nome).map((m) => m.resultado);
  assert.deepEqual(porArquivo('src/carregar.js'), ['inválido', 'inválido']);
  assert.deepEqual(porArquivo('src/soma.js'), ['detectado']);
  const s = r.json.prova.resumo;
  assert.equal(s.invalidos, 2);
  assert.equal(s.detectados, 1);
});

test('R4: sem nenhum defeito válido não é possível medir a eficácia: inconclusivo', () => {
  const dir = copiarExemplo('defeito-quebra-importacao');
  fs.rmSync(path.join(dir, 'src', 'soma.js'));
  const teste = path.join(dir, 'test', 'carregar.test.js');
  fs.writeFileSync(
    teste,
    "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { carregar } from '../src/carregar.js';\n\ntest('carrega o plugin pelo nome', async () => {\n  assert.equal(await carregar('a'), 1);\n});\n",
  );
  const r = cliJson(['verificar', dir]);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo');
  assert.match(todosOsMotivos(r), /não foi possível medir a eficácia dos testes/);
});

test('R5: mutantes abaixo do padrão no contraprova.json nunca aprova, e o motivo diz de onde veio a redução', () => {
  const dir = copiarExemplo('correto');
  fs.writeFileSync(path.join(dir, 'contraprova.json'), `${JSON.stringify({ esquema: 1, comandoDeTeste: null, tempoLimiteSegundos: 600, mutantes: 1 }, null, 2)}\n`);
  const r = cliJson(['verificar', dir]);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo');
  assert.match(todosOsMotivos(r), /critério reduzido pela configuração/);
  assert.match(todosOsMotivos(r), /contraprova\.json/);
});

test('R5: mutantes abaixo do padrão na linha de comando nunca aprova, e o motivo diz que veio da linha de comando', () => {
  const r = cliJson(['verificar', copiarExemplo('correto'), '--mutantes', '2']);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.match(todosOsMotivos(r), /critério reduzido pela configuração/);
  assert.match(todosOsMotivos(r), /linha de comando/);
});

test('R5: se o projeto tem menos pontos de mutação que o orçamento, usar todos não é redução', () => {
  const r = cliJson(['verificar', copiarExemplo('correto'), '--mutantes', '6']);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'aprovado');
});

test('R6: dependência ausente em Node é falha de ambiente, não de comportamento: inconclusivo', () => {
  const r = cliJson(['verificar', copiarExemplo('dependencia-ausente')]);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo');
  assert.match(todosOsMotivos(r), /falha de ambiente, não de comportamento/);
  assert.match(todosOsMotivos(r), /pacote-que-nao-existe-cp/);
});

test('R6: dependência ausente em Python (pytest, erro de coleta) é falha de ambiente (pulado sem Python e pytest)', (t) => {
  if (!pytestExiste()) {
    t.skip('Python com pytest não está instalado nesta máquina: este teste não pôde rodar.');
    return;
  }
  const r = cliJson(['verificar', copiarExemplo('dependencia-ausente-python'), '--comando', 'python -m pytest']);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo');
  assert.match(todosOsMotivos(r), /falha de ambiente, não de comportamento/);
});

test('uma falha comum de asserção continua sendo bloqueado', () => {
  const dir = projetoSoma();
  fs.writeFileSync(path.join(dir, 'src', 'soma.js'), 'export function soma(a, b) {\n  return a - b;\n}\n');
  const r = cliJson(['verificar', dir]);
  assert.equal(r.codigo, 1, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'bloqueado');
});

test('R7: suíte que passa no original mas reage ao caminho da cópia invalida a prova', () => {
  const r = cliJson(['verificar', copiarExemplo('suite-reage-ao-caminho')]);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo');
  assert.equal(r.json.prova.executada, false);
  assert.match(todosOsMotivos(r), /a suíte reage ao ambiente da prova, não ao código/);
});

test('regra 9: se a execução base não passa mais no fim da prova, a prova é inválida', () => {
  // O teste conta as execuções num arquivo da pasta de trabalho. Ordem das execuções: testes (original, 1),
  // base na cópia (2), mutante (3 ou mais, conforme houver sentinela) e, no fim, a base de novo. Passa até a 4a execução.
  const dir = projetoSoma(
    "\ntest('instavel', () => {\n  fs.appendFileSync('contagem.txt', 'x\\n');\n  const n = fs.readFileSync('contagem.txt', 'utf8').split('\\n').filter(Boolean).length;\n  assert.ok(n <= 4, `execucao numero ${n}`);\n});\n",
  );
  const r = cliJson(['verificar', dir]);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo');
  assert.match(todosOsMotivos(r), /execução base não passou mais no fim da prova/);
});

test('regra 7: toda decisão aprovada traz a frase de que aprovado não é garantia', () => {
  const r = cliJson(['verificar', copiarExemplo('correto')]);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.ok(r.json.motivos.includes(FRASE_DE_APROVADO), todosOsMotivos(r));
  const md = fs.readFileSync(path.join(r.saida, 'relatorio.md'), 'utf8');
  assert.ok(md.includes(FRASE_DE_APROVADO));
});

test('regra 6: sem base, o relatório diz que a decisão vale para o projeto inteiro, por amostra', () => {
  const r = cliJson(['verificar', copiarExemplo('correto')]);
  assert.equal(r.json.escopo.tipo, 'projeto-inteiro-amostra');
  const md = fs.readFileSync(path.join(r.saida, 'relatorio.md'), 'utf8');
  assert.match(md, /projeto inteiro, por amostra/);
});

test('regra 6: com base, os defeitos caem só nos arquivos alterados e o escopo é a alteração', () => {
  const dir = criarProjeto({
    'package.json': PACKAGE_JSON_TESTE,
    'src/soma.js': 'export function soma(a, b) {\n  return a + b;\n}\n',
    'src/resto.js': 'export function resto(a, b) {\n  return a - b;\n}\n',
    'test/soma.test.js':
      "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { soma } from '../src/soma.js';\nimport { resto } from '../src/resto.js';\n\n" +
      "test('soma e resto', () => {\n  assert.equal(soma(1, 2), 3);\n  assert.equal(resto(5, 2), 3);\n});\n",
  });
  iniciarRepositorio(dir);
  commitar(dir, 'chore: inicio');
  fs.writeFileSync(path.join(dir, 'src', 'soma.js'), 'export function soma(a, b) {\n  return a + b;\n}\n\nexport function triplo(a) {\n  return a + a + a;\n}\n');
  fs.writeFileSync(
    path.join(dir, 'test', 'soma.test.js'),
    "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { soma, triplo } from '../src/soma.js';\nimport { resto } from '../src/resto.js';\n\n" +
      "test('soma e resto', () => {\n  assert.equal(soma(1, 2), 3);\n  assert.equal(resto(5, 2), 3);\n  assert.equal(triplo(2), 6);\n});\n",
  );
  const r = cliJson(['verificar', dir, '--base', 'HEAD']);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.equal(r.json.escopo.tipo, 'alteracao');
  assert.ok(r.json.prova.mutantes.length > 0);
  for (const m of r.json.prova.mutantes) assert.equal(m.arquivo, 'src/soma.js');
});

test('R8: variável do usuário não chega ao teste e .env não é copiado para a cópia da prova', () => {
  const dir = copiarExemplo('ambiente-e-segredos');
  fs.writeFileSync(path.join(dir, '.env'), 'CHAVE_SECRETA=valor-do-env-1b7d\n');
  fs.writeFileSync(path.join(dir, '.env.example'), 'CHAVE_SECRETA=\n');
  const segredo = 'valor-secreto-9f3a1c';
  const r = cliJson(['verificar', dir], { env: { CP_SEGREDO_DE_TESTE: segredo } });
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'aprovado');
  assert.equal(r.json.seguranca.ambiente.modo, 'filtrado');
  assert.deepEqual(r.json.seguranca.arquivosDeAmbienteOmitidos.nomes, ['.env']);
  assert.equal(r.json.seguranca.arquivosDeAmbienteOmitidos.total, 1);
  assert.equal(r.json.seguranca.isolamento, false);
  assert.equal(JSON.stringify(r.json).includes(segredo), false);
  assert.equal(JSON.stringify(r.json).includes('valor-do-env-1b7d'), false);
});

test('R8: --herdar-ambiente repassa tudo e o relatório registra isso', () => {
  const dir = projetoSoma("\ntest('variavel herdada', () => {\n  assert.equal(process.env.CP_VAR_HERDADA, 'sim');\n});\n");
  const sem = cliJson(['verificar', dir], { env: { CP_VAR_HERDADA: 'sim' } });
  assert.equal(sem.codigo, 1, sem.stdout + sem.stderr);
  assert.equal(sem.json.decisao, 'bloqueado');
  const com = cliJson(['verificar', dir, '--herdar-ambiente'], { env: { CP_VAR_HERDADA: 'sim' } });
  assert.equal(com.codigo, 0, com.stdout + com.stderr);
  assert.equal(com.json.seguranca.ambiente.modo, 'herdado');
  const md = fs.readFileSync(path.join(com.saida, 'relatorio.md'), 'utf8');
  assert.match(md, /herdou todo o ambiente/);
});

test('R8: variável declarada em "ambiente" no contraprova.json é repassada e listada (só o nome)', () => {
  const dir = projetoSoma("\ntest('variavel declarada', () => {\n  assert.equal(process.env.CP_VAR_DECLARADA, 'valor-declarado-77');\n});\n");
  fs.writeFileSync(
    path.join(dir, 'contraprova.json'),
    `${JSON.stringify({ esquema: 1, comandoDeTeste: null, tempoLimiteSegundos: 600, mutantes: 10, ambiente: ['CP_VAR_DECLARADA'] }, null, 2)}\n`,
  );
  const r = cliJson(['verificar', dir], { env: { CP_VAR_DECLARADA: 'valor-declarado-77' } });
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.deepEqual(r.json.seguranca.ambiente.repassadosAlemDoPadrao, ['CP_VAR_DECLARADA']);
  assert.equal(JSON.stringify(r.json).includes('valor-declarado-77'), false);
});

test('R9: pastas de build de frameworks, target e vendor ficam fora do inventário e dos defeitos', () => {
  const codigo = 'export function f(a, b) {\n  return a + b;\n}\n';
  const pastas = ['.next', '.nuxt', '.svelte-kit', '.turbo', '.output', '.parcel-cache', 'target', 'vendor'];
  const arquivos = { 'package.json': PACKAGE_JSON_TESTE, 'src/a.js': codigo };
  for (const p of pastas) arquivos[`${p}/gerado.js`] = codigo;
  const dir = criarProjeto(arquivos);
  assert.deepEqual(listarArquivos(dir), ['package.json', 'src/a.js']);
  const semSrc = criarProjeto(Object.fromEntries(pastas.map((p) => [`${p}/gerado.js`, codigo]).concat([['a.js', codigo]])));
  assert.deepEqual([...coletarCandidatos(semSrc).porArquivo.keys()], ['a.js']);
});
