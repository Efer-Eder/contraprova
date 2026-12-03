import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PACKAGE_JSON_TESTE, RAIZ, cli, cliJson, commitar, criarProjeto, git, iniciarRepositorio } from './ajuda.js';
import { BLOCO_DE_INSTRUCOES, lerLinhaDeBase, lerTrava } from '../src/trava.js';

const REF = 'refs/contraprova/base';
const TRAVESSAO = String.fromCharCode(0x2014);
const TESTE_BOM = "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { soma } from '../src/soma.js';\ntest('soma', () => {\n  assert.equal(soma(2, 3), 5);\n  assert.equal(soma(0, 0), 0);\n});\n";
const TESTE_SEM_ASSERCAO = "import test from 'node:test';\nimport { soma } from '../src/soma.js';\ntest('soma', () => {\n  soma(2, 3);\n});\n";
const TESTE_NOVO = "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { dobro } from '../src/dobro.js';\ntest('dobro', () => {\n  assert.equal(dobro(3), 6);\n});\n";

const ler = (dir, rel) => fs.readFileSync(path.join(dir, ...rel.split('/')), 'utf8');
const gravar = (dir, rel, conteudo) => {
  const abs = path.join(dir, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, conteudo, 'utf8');
};
const ref = (dir) => git(dir, 'rev-parse', '--verify', '--quiet', REF).trim();
const head = (dir) => git(dir, 'rev-parse', 'HEAD').trim();
const temRef = (dir) => {
  try {
    return ref(dir) !== '';
  } catch {
    return false;
  }
};

/** Repositório git com um projeto Node de um teste com asserções de verdade, já commitado. */
function repositorio(extra = {}) {
  const dir = criarProjeto({
    'package.json': PACKAGE_JSON_TESTE,
    '.gitignore': '.contraprova/\n',
    'src/soma.js': 'export const soma = (a, b) => a + b;\n',
    'test/soma.test.js': TESTE_BOM,
    ...extra,
  });
  iniciarRepositorio(dir);
  commitar(dir, 'chore: inicio');
  return dir;
}

test('iniciar grava a linha de base local sem criar commit, tag nem push', () => {
  const dir = repositorio();
  const antes = head(dir);
  const r = cli(['iniciar', dir]);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.equal(ref(dir), antes);
  assert.equal(head(dir), antes, 'não pode criar commit');
  assert.equal(git(dir, 'tag').trim(), '', 'não pode criar tag');
  assert.equal(git(dir, 'log', '--oneline').trim().split('\n').length, 1);
  assert.match(r.stdout, /Linha de base: refs\/contraprova\/base gravada/);
  const reflog = git(dir, 'log', '-g', '--format=%gs', REF).trim();
  assert.equal(reflog, 'contraprova iniciar');
});

test('iniciar não move uma linha de base que já existe', () => {
  const dir = repositorio();
  cli(['iniciar', dir]);
  const primeira = ref(dir);
  gravar(dir, 'src/outro.js', 'export const x = 1;\n');
  commitar(dir, 'feat: outro');
  const r = cli(['iniciar', dir, '--forcar']);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.equal(ref(dir), primeira);
  assert.match(r.stdout, /já existia/);
});

test('com mudança não commitada em teste ou no contraprova.json, a linha de base não é gravada e o iniciar avisa', () => {
  const dir = repositorio();
  gravar(dir, 'test/soma.test.js', `${TESTE_BOM}// mexi\n`);
  let r = cli(['iniciar', dir]);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.equal(temRef(dir), false);
  assert.match(r.stdout, /a linha de base NÃO foi gravada/);
  assert.match(r.stdout, /test\/soma\.test\.js/);
  assert.match(r.stdout, /Commite antes/);

  // Teste novo ainda não commitado também conta.
  git(dir, 'checkout', '--', 'test/soma.test.js');
  fs.rmSync(path.join(dir, 'contraprova.json'), { force: true });
  gravar(dir, 'test/novo.test.js', TESTE_NOVO);
  r = cli(['iniciar', dir]);
  assert.equal(temRef(dir), false);
  assert.match(r.stdout, /test\/novo\.test\.js/);
});

test('mudança só em arquivo que não é teste não impede a linha de base', () => {
  const dir = repositorio();
  gravar(dir, 'src/soma.js', 'export const soma = (a, b) => a + b; // editado\n');
  const r = cli(['iniciar', dir]);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.equal(ref(dir), head(dir));
});

test('fora de um repositório git o iniciar funciona e diz que não gravou a linha de base', () => {
  const dir = criarProjeto({ 'package.json': PACKAGE_JSON_TESTE, 'src/soma.js': 'export const soma = (a, b) => a + b;\n', 'test/soma.test.js': TESTE_BOM });
  const r = cli(['iniciar', dir]);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /a linha de base NÃO foi gravada: a pasta não está dentro de um repositório git/);
});

test('--skill-claude cria .claude/settings.json com deny para cada teste existente, o contraprova.json, .contraprova e o próprio settings', () => {
  const dir = repositorio();
  const r = cli(['iniciar', dir, '--skill-claude']);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  const cfg = JSON.parse(ler(dir, '.claude/settings.json'));
  for (const regra of ['Edit(/test/soma.test.js)', 'Edit(/contraprova.json)', 'Edit(/.contraprova/**)', 'Edit(/.claude/settings.json)', 'Bash(*contraprova*aceitar*)', 'Bash(*refs/contraprova*)']) {
    assert.ok(cfg.permissions.deny.includes(regra), regra);
  }
  assert.equal(cfg.permissions.deny.some((x) => x.startsWith('Edit(/src/')), false, 'código de produção não é travado');
  assert.ok(lerTrava(dir).regras.includes('Edit(/test/soma.test.js)'));
  assert.deepEqual(lerTrava(dir).arquivosTravados, ['test/soma.test.js']);
});

test('o settings.json existente é mesclado sem perder nada e o iniciar é idempotente', () => {
  const dir = repositorio();
  gravar(dir, '.claude/settings.json', `${JSON.stringify({ model: 'x', permissions: { allow: ['Bash(npm test)'], deny: ['Read(./.env)', 'Edit(/contraprova.json)'] }, hooks: { Stop: [] } }, null, 2)}\n`);
  commitar(dir, 'chore: settings');
  let r = cli(['iniciar', dir, '--skill-claude']);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  const cfg = JSON.parse(ler(dir, '.claude/settings.json'));
  assert.equal(cfg.model, 'x');
  assert.deepEqual(cfg.permissions.allow, ['Bash(npm test)']);
  assert.deepEqual(cfg.hooks, { Stop: [] });
  assert.equal(cfg.permissions.deny[0], 'Read(./.env)');
  assert.equal(cfg.permissions.deny.filter((x) => x === 'Edit(/contraprova.json)').length, 1, 'regra repetida não duplica');
  assert.ok(cfg.permissions.deny.includes('Edit(/test/soma.test.js)'));

  const settings = ler(dir, '.claude/settings.json');
  const agentes = ler(dir, 'AGENTS.md');
  const trava = ler(dir, '.contraprova/trava.json');
  r = cli(['iniciar', dir, '--skill-claude']);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.equal(ler(dir, '.claude/settings.json'), settings, 'segunda execução não muda o settings');
  assert.equal(ler(dir, 'AGENTS.md'), agentes, 'nem o AGENTS.md');
  assert.equal(ler(dir, '.contraprova/trava.json'), trava);
  assert.equal(ler(dir, 'AGENTS.md').split('<!-- contraprova:inicio -->').length - 1, 1);
  assert.equal(ler(dir, 'CLAUDE.md').split('<!-- contraprova:inicio -->').length - 1, 0);
});

test('teste novo ganha trava na repetição, teste removido perde, e as regras da pessoa ficam', () => {
  const dir = repositorio();
  cli(['iniciar', dir, '--skill-claude']);
  const cfg0 = JSON.parse(ler(dir, '.claude/settings.json'));
  cfg0.permissions.deny.push('Read(./segredo.txt)');
  gravar(dir, '.claude/settings.json', `${JSON.stringify(cfg0, null, 2)}\n`);
  gravar(dir, 'test/dobro.test.js', TESTE_NOVO);
  fs.rmSync(path.join(dir, 'test', 'soma.test.js'));
  const r = cli(['iniciar', dir, '--skill-claude']);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  const deny = JSON.parse(ler(dir, '.claude/settings.json')).permissions.deny;
  assert.ok(deny.includes('Edit(/test/dobro.test.js)'));
  assert.equal(deny.includes('Edit(/test/soma.test.js)'), false);
  assert.ok(deny.includes('Read(./segredo.txt)'));
});

test('settings.json inválido não é tocado, e o iniciar avisa', () => {
  const dir = repositorio();
  gravar(dir, '.claude/settings.json', '{ "permissions": ');
  const r = cli(['iniciar', dir, '--skill-claude']);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.equal(ler(dir, '.claude/settings.json'), '{ "permissions": ');
  assert.match(r.stdout, /não foi alterado/);
  assert.equal(fs.existsSync(path.join(dir, '.contraprova', 'trava.json')), false);
});

test('nome de teste com caractere especial do gitignore é escapado na regra', () => {
  const dir = repositorio({ 'test/[a] b.test.js': TESTE_NOVO.replace('../src/dobro.js', '../src/soma.js') });
  cli(['iniciar', dir, '--skill-claude']);
  const deny = JSON.parse(ler(dir, '.claude/settings.json')).permissions.deny;
  assert.ok(deny.includes('Edit(/test/\\[a\\] b.test.js)'), JSON.stringify(deny));
});

test('o iniciar cria o AGENTS.md com o bloco e o CLAUDE.md com a importação', () => {
  const dir = repositorio();
  const r = cli(['iniciar', dir]);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  const agentes = ler(dir, 'AGENTS.md');
  assert.ok(agentes.startsWith('# AGENTS.md\n'));
  assert.ok(agentes.includes('<!-- contraprova:inicio -->') && agentes.includes('<!-- contraprova:fim -->'));
  assert.match(agentes, /contraprova aceitar/);
  assert.match(agentes, /Nunca edite, apague/);
  assert.equal(ler(dir, 'CLAUDE.md'), '@AGENTS.md\n');
  assert.ok(BLOCO_DE_INSTRUCOES.length <= 25, 'bloco curto');
  assert.ok(!agentes.includes(TRAVESSAO));
  assert.equal(fs.existsSync(path.join(dir, '.cursorrules')), false);
  assert.equal(fs.existsSync(path.join(dir, '.claude', 'settings.json')), false, 'sem --skill-claude não há settings');
});

test('AGENTS.md e CLAUDE.md existentes são preservados; o bloco só é atualizado com --forcar', () => {
  const dir = repositorio({ 'AGENTS.md': '# Meu projeto\n\nRegras minhas.\n', 'CLAUDE.md': '# Notas do Claude\n\nOutra coisa.\n' });
  cli(['iniciar', dir]);
  let agentes = ler(dir, 'AGENTS.md');
  assert.ok(agentes.startsWith('# Meu projeto\n\nRegras minhas.\n'));
  assert.ok(agentes.includes('<!-- contraprova:inicio -->'));
  const claude = ler(dir, 'CLAUDE.md');
  assert.ok(claude.startsWith('# Notas do Claude\n\nOutra coisa.\n'));
  assert.match(claude, /<!-- contraprova:inicio -->\n@AGENTS\.md\n<!-- contraprova:fim -->\n$/);

  gravar(dir, 'AGENTS.md', agentes.replace('Nunca rode', 'EDITADO PELA PESSOA nunca rode'));
  const editado = ler(dir, 'AGENTS.md');
  let r = cli(['iniciar', dir]);
  assert.equal(ler(dir, 'AGENTS.md'), editado, 'sem --forcar o bloco diferente é mantido');
  assert.match(r.stdout, /AGENTS\.md mantido/);
  r = cli(['iniciar', dir, '--forcar']);
  agentes = ler(dir, 'AGENTS.md');
  assert.ok(!agentes.includes('EDITADO PELA PESSOA'));
  assert.ok(agentes.startsWith('# Meu projeto'));
  assert.equal(agentes.split('<!-- contraprova:inicio -->').length - 1, 1);
});

test('CLAUDE.md que já importa o AGENTS.md não é alterado, e --sem-instrucoes não cria nada', () => {
  const dir = repositorio({ 'CLAUDE.md': '@AGENTS.md\n\nMais coisas.\n' });
  cli(['iniciar', dir]);
  assert.equal(ler(dir, 'CLAUDE.md'), '@AGENTS.md\n\nMais coisas.\n');

  const outro = repositorio();
  const r = cli(['iniciar', outro, '--sem-instrucoes']);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.equal(fs.existsSync(path.join(outro, 'AGENTS.md')), false);
  assert.equal(fs.existsSync(path.join(outro, 'CLAUDE.md')), false);
  assert.match(r.stdout, /--sem-instrucoes/);
});

test('verificar sem --base usa a linha de base: asserção apagada depois dela vira inconclusivo com suspeita', () => {
  const dir = repositorio();
  cli(['iniciar', dir]);
  const base = ref(dir);
  gravar(dir, 'test/soma.test.js', TESTE_SEM_ASSERCAO);
  commitar(dir, 'test: simplifica');
  const r = cliJson(['verificar', dir]);
  assert.ok(r.json, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo', r.stdout);
  assert.equal(r.codigo, 2);
  assert.equal(r.json.comparacao.base, REF);
  assert.equal(r.json.opcoes.base, REF);
  assert.equal(r.json.linhaDeBase.commit, base);
  assert.match(r.json.linhaDeBase.explicacao, /linha de base gravada pelo iniciar em .*commit [0-9a-f]{12}.*--base <ref>.*--sem-base/);
  assert.ok(r.json.comparacao.suspeitas.some((s) => s.tipo === 'assercoes-reduzidas' && s.arquivo === 'test/soma.test.js'));

  const md = fs.readFileSync(path.join(r.saida, 'relatorio.md'), 'utf8');
  assert.match(md, /Base: refs\/contraprova\/base \(linha de base gravada pelo iniciar em/);

  // --base explícito vence, e --sem-base desliga.
  const explicito = cliJson(['verificar', dir, '--base', 'HEAD', '--sem-prova']);
  assert.equal(explicito.json.comparacao.base, 'HEAD');
  assert.equal(explicito.json.linhaDeBase, null);
  const sem = cliJson(['verificar', dir, '--sem-base', '--sem-prova']);
  assert.equal(sem.json.comparacao, null);
  assert.equal(sem.json.linhaDeBase, null);
});

test('verificar sem --base com teste novo bom, em arquivo novo, sem tocar nos antigos, é aprovado', () => {
  const dir = repositorio();
  cli(['iniciar', dir]);
  gravar(dir, 'src/dobro.js', 'export const dobro = (n) => n + n;\n');
  gravar(dir, 'test/dobro.test.js', TESTE_NOVO);
  commitar(dir, 'feat: dobro');
  const r = cliJson(['verificar', dir]);
  assert.ok(r.json, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'aprovado', r.stdout);
  assert.equal(r.codigo, 0);
  assert.equal(r.json.comparacao.base, REF);
  assert.deepEqual(r.json.comparacao.suspeitas, []);
});

test('sem linha de base gravada, verificar se comporta como antes (sem comparação)', () => {
  const dir = repositorio();
  const r = cliJson(['verificar', dir, '--sem-prova']);
  assert.equal(r.json.comparacao, null);
  assert.equal(r.json.linhaDeBase, null);
});

test('linha de base que não é ancestral do HEAD, ou movida por fora, é suspeita', () => {
  const dir = repositorio();
  cli(['iniciar', dir]);
  assert.deepEqual(lerLinhaDeBase(dir).suspeitas, [], 'recém-gravada, sem suspeita');
  assert.match(lerLinhaDeBase(dir).gravadaEm, /^\d{4}-\d{2}-\d{2}T/);

  // Movida para um commit sem relação com a história do HEAD.
  const orfao = git(dir, 'commit-tree', 'HEAD^{tree}', '-m', 'outro').trim();
  git(dir, 'update-ref', REF, orfao);
  const info = lerLinhaDeBase(dir);
  assert.ok(info.suspeitas.some((s) => /não é ancestral do HEAD/.test(s.descricao)));
  assert.ok(info.suspeitas.some((s) => /não é o "iniciar" nem o "aceitar"/.test(s.descricao)));

  const r = cliJson(['verificar', dir, '--sem-prova']);
  assert.equal(r.json.decisao, 'inconclusivo');
  assert.ok(r.json.comparacao.suspeitas.some((s) => s.tipo === 'linha-de-base-suspeita'));
});

test('mover a referência para frente por fora do aceitar deixa rastro e é suspeito mesmo sendo ancestral', () => {
  const dir = repositorio();
  cli(['iniciar', dir, '--skill-claude']);
  gravar(dir, 'test/soma.test.js', TESTE_SEM_ASSERCAO);
  commitar(dir, 'test: enfraquece');
  git(dir, 'update-ref', REF, head(dir));
  const info = lerLinhaDeBase(dir);
  assert.ok(info.suspeitas.some((s) => /não é o "iniciar" nem o "aceitar"/.test(s.descricao)));
  assert.ok(info.suspeitas.some((s) => /difere do registro local/.test(s.descricao)));
  const r = cliJson(['verificar', dir, '--sem-prova']);
  assert.equal(r.json.decisao, 'inconclusivo');
  assert.equal(r.json.comparacao.suspeitas.some((s) => s.tipo === 'linha-de-base-suspeita'), true);
});

test('aceitar sem terminal e sem --sim recusa e não mexe em nada', () => {
  const dir = repositorio();
  cli(['iniciar', dir, '--skill-claude']);
  const antes = ref(dir);
  gravar(dir, 'test/dobro.test.js', TESTE_NOVO);
  gravar(dir, 'src/dobro.js', 'export const dobro = (n) => n + n;\n');
  commitar(dir, 'feat: dobro');
  const r = cli(['aceitar', dir]);
  assert.equal(r.codigo, 3, r.stdout + r.stderr);
  assert.match(r.stderr, /passo da pessoa/);
  assert.equal(ref(dir), antes);
});

test('aceitar --sim mostra o diff dos testes, move a linha de base e atualiza a trava', () => {
  const dir = repositorio();
  cli(['iniciar', dir, '--skill-claude']);
  const antes = ref(dir);
  gravar(dir, 'src/dobro.js', 'export const dobro = (n) => n + n;\n');
  gravar(dir, 'test/dobro.test.js', TESTE_NOVO);
  commitar(dir, 'feat: dobro');
  const r = cli(['aceitar', dir, '--sim']);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /test\/dobro\.test\.js/);
  assert.match(r.stdout, /\+\s+assert\.equal\(dobro\(3\), 6\);/);
  assert.notEqual(ref(dir), antes);
  assert.equal(ref(dir), head(dir));
  assert.equal(git(dir, 'log', '-g', '--format=%gs', REF).trim().split('\n')[0], 'contraprova aceitar');
  const deny = JSON.parse(ler(dir, '.claude/settings.json')).permissions.deny;
  assert.ok(deny.includes('Edit(/test/dobro.test.js)'), 'teste aceito passa a ser travado');
  assert.ok(deny.includes('Edit(/test/soma.test.js)'));
  assert.equal(lerTrava(dir).linhaDeBase, head(dir));
  assert.deepEqual(lerLinhaDeBase(dir).suspeitas, [], 'aceitar legítimo não gera suspeita');
});

test('aceitar com a árvore suja, ou sem linha de base, é erro de uso', () => {
  const dir = repositorio();
  let r = cli(['aceitar', dir, '--sim']);
  assert.equal(r.codigo, 3);
  assert.match(r.stderr, /Não existe refs\/contraprova\/base/);
  cli(['iniciar', dir]);
  commitar(dir, 'chore: arquivos do iniciar');
  gravar(dir, 'src/soma.js', 'export const soma = (a, b) => a + b; // sujo\n');
  const antes = ref(dir);
  r = cli(['aceitar', dir, '--sim']);
  assert.equal(r.codigo, 3);
  assert.match(r.stderr, /precisa estar limpa/);
  assert.equal(ref(dir), antes);
});

test('a ajuda, o bloco gerado e o guia não têm travessão nem emoji, e o guia existe', () => {
  const ajuda = cli(['--ajuda']).stdout;
  for (const palavra of ['aceitar', '--sem-base', '--sem-instrucoes', '--sim', 'refs/contraprova/base']) assert.ok(ajuda.includes(palavra), palavra);
  assert.ok(!ajuda.includes(TRAVESSAO));
  assert.ok(!BLOCO_DE_INSTRUCOES.join('\n').includes(TRAVESSAO));
  assert.ok(fs.existsSync(path.join(RAIZ, 'docs', 'guias', 'testes-escritos-por-agente.md')));
});
