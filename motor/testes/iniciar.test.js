import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PACKAGE_JSON_TESTE, RAIZ, cli, cliJson, commitar, copiarExemplo, criarProjeto, iniciarRepositorio } from './ajuda.js';

const TESTE = "import test from 'node:test';\nimport assert from 'node:assert/strict';\ntest('um', () => { assert.equal(1, 1); });\n";
const SKILL = fs.readFileSync(path.join(RAIZ, 'skills', 'contraprova', 'SKILL.md'), 'utf8');

const projetoNode = () => criarProjeto({ 'package.json': PACKAGE_JSON_TESTE, 'src/a.js': 'export const a = 1;\n', 'test/a.test.js': TESTE });
const lerConfig = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'contraprova.json'), 'utf8'));
const gravarConfig = (dir, obj) => fs.writeFileSync(path.join(dir, 'contraprova.json'), typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2));

test('iniciar grava o contraprova.json com o comando detectado e não executa nada do projeto', () => {
  const dir = projetoNode();
  fs.writeFileSync(path.join(dir, 'marcador.js'), "require('fs').writeFileSync('executou.txt', 'x');\n");
  const r = cli(['iniciar', dir]);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.deepEqual(lerConfig(dir), { esquema: 1, comandoDeTeste: 'npm test', tempoLimiteSegundos: 600, mutantes: 10 });
  assert.equal(fs.existsSync(path.join(dir, 'executou.txt')), false);
  assert.equal(fs.existsSync(path.join(dir, '.contraprova')), false, 'iniciar não deve gerar relatório');
  assert.equal(fs.existsSync(path.join(dir, '.gitignore')), false, 'iniciar não pode criar nem editar o .gitignore');
  assert.match(r.stdout, /Ecossistema: node/);
  assert.match(r.stdout, /Comando de teste: npm test \(origem: scripts\.test do package\.json/);
  assert.match(r.stdout, /Arquivos de teste: 1/);
  assert.match(r.stdout, /Próximo passo: rode "contraprova verificar"/);
  assert.match(r.stdout, /\.contraprova\/ no \.gitignore/);
  assert.match(r.stdout, /consultivo local/);
});

test('iniciar aceita --comando, --mutantes e --tempo-limite e grava esses valores', () => {
  const dir = projetoNode();
  const r = cli(['iniciar', dir, '--comando', 'make teste', '--mutantes', '4', '--tempo-limite', '90']);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.deepEqual(lerConfig(dir), { esquema: 1, comandoDeTeste: 'make teste', tempoLimiteSegundos: 90, mutantes: 4 });
});

test('sem comando detectado grava null e avisa', () => {
  const dir = criarProjeto({ 'LEIAME.txt': 'nada' });
  const r = cli(['iniciar', dir]);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.equal(lerConfig(dir).comandoDeTeste, null);
  assert.match(r.stdout, /nenhum comando de teste foi detectado/);
  assert.match(r.stdout, /--comando/);
  assert.match(r.stdout, /ecossistema \(só Node\.js e Python/);
});

test('iniciar não sobrescreve um contraprova.json existente sem --forcar', () => {
  const dir = projetoNode();
  const meu = { esquema: 1, comandoDeTeste: 'meu comando', tempoLimiteSegundos: 33, mutantes: 2 };
  gravarConfig(dir, meu);
  const antes = fs.readFileSync(path.join(dir, 'contraprova.json'), 'utf8');
  const r = cli(['iniciar', dir]);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.equal(fs.readFileSync(path.join(dir, 'contraprova.json'), 'utf8'), antes);
  assert.match(r.stdout, /mantido/);
  assert.match(r.stdout, /--forcar/);

  const f = cli(['iniciar', dir, '--forcar']);
  assert.equal(f.codigo, 0, f.stdout + f.stderr);
  assert.deepEqual(lerConfig(dir), { esquema: 1, comandoDeTeste: 'npm test', tempoLimiteSegundos: 600, mutantes: 10 });
  assert.match(f.stdout, /sobrescrito/);
});

test('iniciar avisa quando o contraprova.json existente é inválido, sem apagá-lo', () => {
  const dir = projetoNode();
  gravarConfig(dir, '{ quebrado');
  const r = cli(['iniciar', dir]);
  assert.equal(r.codigo, 0);
  assert.equal(fs.readFileSync(path.join(dir, 'contraprova.json'), 'utf8'), '{ quebrado');
  assert.match(r.stdout, /existente é inválido/);
});

test('--com-skill copia a skill do pacote para .agents/skills e não toca no resto', () => {
  const dir = projetoNode();
  const r = cli(['init', dir, '--com-skill']);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  const destino = path.join(dir, '.agents', 'skills', 'contraprova', 'SKILL.md');
  assert.equal(fs.readFileSync(destino, 'utf8'), SKILL);
  assert.equal(fs.existsSync(path.join(dir, '.claude')), false, '--com-skill sozinho não mexe em .claude');
  assert.match(r.stdout, /Skill \.agents\/skills\/contraprova\/SKILL\.md: criado/);
});

test('sem --com-skill nenhuma skill é copiada', () => {
  const dir = projetoNode();
  cli(['iniciar', dir]);
  assert.equal(fs.existsSync(path.join(dir, '.agents')), false);
  assert.equal(fs.existsSync(path.join(dir, '.claude')), false);
});

test('--skill-claude copia para .claude/skills e pode ser combinada com --com-skill', () => {
  const dir = projetoNode();
  const r = cli(['iniciar', dir, '--skill-claude']);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.equal(fs.readFileSync(path.join(dir, '.claude', 'skills', 'contraprova', 'SKILL.md'), 'utf8'), SKILL);
  assert.equal(fs.existsSync(path.join(dir, '.agents')), false);
  const dois = projetoNode();
  cli(['iniciar', dois, '--skill-claude', '--com-skill']);
  assert.ok(fs.existsSync(path.join(dois, '.claude', 'skills', 'contraprova', 'SKILL.md')));
  assert.ok(fs.existsSync(path.join(dois, '.agents', 'skills', 'contraprova', 'SKILL.md')));
});

test('a skill existente e diferente só é sobrescrita com --forcar', () => {
  const dir = projetoNode();
  const destino = path.join(dir, '.agents', 'skills', 'contraprova', 'SKILL.md');
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.writeFileSync(destino, 'minha versão\n');
  const r = cli(['iniciar', dir, '--com-skill']);
  assert.equal(r.codigo, 0);
  assert.equal(fs.readFileSync(destino, 'utf8'), 'minha versão\n');
  assert.match(r.stdout, /mantido/);
  cli(['iniciar', dir, '--com-skill', '--forcar']);
  assert.equal(fs.readFileSync(destino, 'utf8'), SKILL);
});

test('iniciar com --json devolve o resumo estruturado', () => {
  const dir = projetoNode();
  const r = cli(['iniciar', dir, '--json']);
  const j = JSON.parse(r.stdout);
  assert.equal(j.comando, 'iniciar');
  assert.equal(j.comandoDeTeste.comando, 'npm test');
  assert.equal(j.configuracao.situacao, 'criado');
  assert.equal(j.investigacao.totais.arquivosDeTeste, 1);
});

test('iniciar em diretório inexistente é erro de uso', () => {
  const r = cli(['iniciar', path.join(RAIZ, 'nao-existe-xyz')]);
  assert.equal(r.codigo, 3);
});

test('check é sinônimo de verificar', () => {
  const dir = copiarExemplo('correto');
  const r = cliJson(['check', dir, '--sem-prova']);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.equal(r.json.comando, 'verificar');
  assert.equal(r.json.decisao, 'aprovado');
});

test('verificar lê o contraprova.json: comando, tempo limite e mutantes vêm do arquivo', () => {
  const dir = copiarExemplo('correto');
  gravarConfig(dir, { esquema: 1, comandoDeTeste: 'npm run test', tempoLimiteSegundos: 120, mutantes: 3 });
  const r = cliJson(['verificar', dir]);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.equal(r.json.comandoDeTeste.comando, 'npm run test');
  assert.match(r.json.comandoDeTeste.origem, /contraprova\.json/);
  assert.equal(r.json.prova.resumo.total, 3);
  assert.equal(r.json.opcoes.tempoLimiteSegundos, 120);
  const v = r.json.configuracao.valores;
  assert.equal(v.comandoDeTeste.origem, 'contraprova.json');
  assert.equal(v.mutantes.origem, 'contraprova.json');
  assert.equal(v.tempoLimiteSegundos.origem, 'contraprova.json');
});

test('a linha de comando vence o arquivo', () => {
  const dir = copiarExemplo('correto');
  gravarConfig(dir, { esquema: 1, comandoDeTeste: 'comando-que-nao-existe-xyz', tempoLimiteSegundos: 120, mutantes: 3 });
  const r = cliJson(['verificar', dir, '--comando', 'npm test', '--mutantes', '2', '--tempo-limite', '200']);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.equal(r.json.comandoDeTeste.comando, 'npm test');
  assert.equal(r.json.prova.resumo.total, 2);
  assert.equal(r.json.opcoes.tempoLimiteSegundos, 200);
  const v = r.json.configuracao.valores;
  assert.equal(v.comandoDeTeste.origem, 'linha de comando');
  assert.equal(v.mutantes.origem, 'linha de comando');
  assert.equal(v.tempoLimiteSegundos.origem, 'linha de comando');
});

test('sem contraprova.json a origem é o padrão do motor e não há aviso de edição', () => {
  const dir = copiarExemplo('correto');
  const r = cliJson(['verificar', dir, '--sem-prova']);
  assert.equal(r.json.configuracao.arquivo, null);
  assert.equal(r.json.configuracao.valores.mutantes.origem, 'padrão do motor');
  assert.equal(r.json.configuracao.valores.comandoDeTeste.origem, 'detectado pela investigação');
});

test('o relatório registra o sha256 do arquivo e avisa que ele não é política protegida', () => {
  const dir = copiarExemplo('correto');
  gravarConfig(dir, { esquema: 1, comandoDeTeste: null, tempoLimiteSegundos: 300, mutantes: 10 });
  const sha = createHash('sha256').update(fs.readFileSync(path.join(dir, 'contraprova.json'))).digest('hex');
  const r = cliJson(['verificar', dir, '--sem-prova']);
  assert.equal(r.json.configuracao.sha256, sha);
  assert.match(r.json.configuracao.aviso, /editável por quem edita o projeto, inclusive o agente/);
  assert.match(r.json.configuracao.aviso, /não é política protegida/);
  const md = fs.readFileSync(path.join(r.saida, 'relatorio.md'), 'utf8');
  assert.ok(md.includes(sha));
  assert.match(md, /não é política protegida/);
  assert.match(r.stdout, /"sha256"/);
});

const INVALIDOS = {
  'JSON quebrado': '{ "esquema": 1,',
  'esquema desconhecido': '{ "esquema": 2 }',
  'sem esquema': '{ "mutantes": 3 }',
  'mutantes fora do tipo': '{ "esquema": 1, "mutantes": "dez" }',
  'mutantes não inteiro': '{ "esquema": 1, "mutantes": 2.5 }',
  'tempo negativo': '{ "esquema": 1, "tempoLimiteSegundos": -1 }',
  'comando fora do tipo': '{ "esquema": 1, "comandoDeTeste": 5 }',
  'chave desconhecida (erro de digitação)': '{ "esquema": 1, "mutante": 3 }',
  'não é objeto': '[1, 2]',
};

for (const [nome, conteudo] of Object.entries(INVALIDOS)) {
  test(`contraprova.json inválido (${nome}) dá erro de uso, nunca é ignorado`, () => {
    const dir = copiarExemplo('correto');
    gravarConfig(dir, conteudo);
    const r = cli(['verificar', dir, '--sem-prova', '--saida', path.join(dir, '..', 'saida-invalida')]);
    assert.equal(r.codigo, 3, r.stdout + r.stderr);
    assert.match(r.stderr, /contraprova\.json inválido/);
    assert.doesNotMatch(r.stdout, /APROVADO|Decisão/);
    const p = cli(['provar', dir]);
    assert.equal(p.codigo, 3, p.stdout + p.stderr);
  });
}

test('um contraprova.json válido de verdade não é rejeitado pelo validador', () => {
  const dir = copiarExemplo('correto');
  gravarConfig(dir, { esquema: 1, comandoDeTeste: null });
  const r = cliJson(['verificar', dir, '--sem-prova']);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
});

function repositorioComConfig(config) {
  const dir = criarProjeto({ 'package.json': PACKAGE_JSON_TESTE, 'src/a.js': 'export const a = 1;\n', 'test/a.test.js': TESTE });
  gravarConfig(dir, config);
  iniciarRepositorio(dir);
  commitar(dir, 'chore: base');
  return dir;
}

const BASE_CFG = { esquema: 1, comandoDeTeste: 'npm test', tempoLimiteSegundos: 600, mutantes: 10 };

function suspeitasDeConfig(dir) {
  const r = cliJson(['comparar', dir, '--base', 'HEAD']);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  return r.json.comparacao.suspeitas.filter((s) => /^(?:configuracao|politica)/.test(s.tipo));
}

const ENFRAQUECIMENTOS = {
  'menos mutantes': [{ ...BASE_CFG, mutantes: 2 }, /caiu de 10 para 2/],
  'comando de teste trocado': [{ ...BASE_CFG, comandoDeTeste: 'node -e "0"' }, /mudou de "npm test" para "node -e/],
  'tempo limite muito menor': [{ ...BASE_CFG, tempoLimiteSegundos: 5 }, /caiu de 600 para 5/],
  'comando de teste trocado por outro comando válido':[{ ...BASE_CFG, comandoDeTeste: 'npm run outro' }, /mudou de "npm test" para "npm run outro"/],
};

for (const [nome, [novo, esperado]] of Object.entries(ENFRAQUECIMENTOS)) {
  test(`comparar: ${nome} vira suspeita, com o diff explicado`, () => {
    const dir = repositorioComConfig(BASE_CFG);
    gravarConfig(dir, novo);
    const s = suspeitasDeConfig(dir);
    assert.equal(s.length, 1, JSON.stringify(s));
    assert.equal(s[0].tipo, 'configuracao-enfraquecida');
    assert.match(s[0].descricao, esperado);
    assert.ok(s[0].evidencia.some((l) => l.startsWith('-') || l.startsWith('+')), 'a evidência deveria trazer linhas do diff');
  });
}

test('comparar: remover o contraprova.json vira suspeita', () => {
  const dir = repositorioComConfig(BASE_CFG);
  fs.rmSync(path.join(dir, 'contraprova.json'));
  const s = suspeitasDeConfig(dir);
  assert.equal(s.length, 1, JSON.stringify(s));
  assert.equal(s[0].tipo, 'configuracao-enfraquecida');
  assert.match(s[0].descricao, /foi removido/);
});

test('comparar: reforçar a configuração (mais mutantes, mais tempo) não é suspeita', () => {
  const dir = repositorioComConfig(BASE_CFG);
  gravarConfig(dir, { ...BASE_CFG, mutantes: 20, tempoLimiteSegundos: 900 });
  assert.deepEqual(suspeitasDeConfig(dir), []);
});

test('comparar: o arquivo criado pelo iniciar (comando igual ao detectado) não é suspeita', () => {
  const dir = projetoNode();
  iniciarRepositorio(dir);
  commitar(dir, 'chore: base sem config');
  assert.equal(cli(['iniciar', dir]).codigo, 0);
  commitar(dir, 'chore: adiciona contraprova.json');
  const r = cliJson(['comparar', dir, '--base', 'HEAD~1']);
  assert.deepEqual(r.json.comparacao.suspeitas, []);
});

test('comparar: um contraprova.json novo que troca o comando detectado é suspeita', () => {
  const dir = projetoNode();
  iniciarRepositorio(dir);
  commitar(dir, 'chore: base sem config');
  gravarConfig(dir, { ...BASE_CFG, comandoDeTeste: 'node -e "0"' });
  commitar(dir, 'chore: adiciona contraprova.json');
  const r = cliJson(['comparar', dir, '--base', 'HEAD~1']);
  const s = r.json.comparacao.suspeitas.filter((x) => x.tipo === 'configuracao-enfraquecida');
  assert.equal(s.length, 1, JSON.stringify(r.json.comparacao.suspeitas));
});

test('verificar --base: enfraquecer o contraprova.json deixa a decisão inconclusiva', () => {
  const dir = repositorioComConfig(BASE_CFG);
  gravarConfig(dir, { ...BASE_CFG, mutantes: 1 });
  const r = cliJson(['verificar', dir, '--base', 'HEAD', '--sem-prova']);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo');
  assert.ok(r.json.motivos.some((m) => /suspeita\(s\) de enfraquecimento/.test(m)));
  assert.ok(r.json.comparacao.suspeitas.some((s) => s.tipo === 'configuracao-enfraquecida'));
});
