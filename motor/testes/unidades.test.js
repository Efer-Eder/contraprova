import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { validarConfiguracao } from '../src/configuracao.js';
import { decidirPorUnidade } from '../src/decidir.js';
import { investigar } from '../src/investigar.js';
import { EXEMPLOS, PACKAGE_JSON_TESTE, cli, cliJson, commitar, copiarExemplo, criarProjeto, goExiste, hashDaArvore, iniciarRepositorio, pythonExiste } from './ajuda.js';

const comGo = { skip: goExiste() ? false : 'o go não está no PATH desta máquina: este teste não pôde rodar.' };
const comPython = { skip: pythonExiste() ? false : 'Python não está instalado nesta máquina: este teste não pôde rodar.' };
const ex = (nome) => path.join(EXEMPLOS, nome);
const lerExemplo = (...partes) => fs.readFileSync(path.join(EXEMPLOS, ...partes), 'utf8');

const CALC = lerExemplo('correto', 'src', 'calc.js');
const CALC_TESTE = lerExemplo('correto', 'test', 'calc.test.js');
const RAIZ_COM_WORKSPACES = JSON.stringify({ name: 'm', version: '0.0.0', private: true, workspaces: ['packages/*'] });

/** Arquivos de uma unidade Node.js com testes que conferem o resultado (seis pontos de mutação). */
const unidadeNode = (pasta) => ({
  [`${pasta}/package.json`]: PACKAGE_JSON_TESTE.replace('"name": "p"', `"name": "${pasta.replace(/[^a-z]/g, '-')}"`),
  [`${pasta}/src/calc.js`]: CALC,
  [`${pasta}/test/calc.test.js`]: CALC_TESTE,
});
const monorepoNode = (extra = {}) => criarProjeto({ 'package.json': RAIZ_COM_WORKSPACES, ...unidadeNode('packages/a'), ...unidadeNode('packages/b'), ...extra });
const lerMd = (r) => fs.readFileSync(path.join(r.saida, 'relatorio.md'), 'utf8');
const decisoes = (json) => Object.fromEntries(json.unidades.map((u) => [`${u.caminho}:${u.ecossistema.id}`, u.decisao]));

// Agregação da decisão (função pura)

const mutante = (resultado) => ({ id: 1, arquivo: 'src/a.js', linha: 1, resultado, ecossistema: 'node' });

function sintetica(caminho, tipo = 'aprovado', extra = {}) {
  const u = {
    caminho,
    ecossistema: 'node',
    nome: 'Node.js',
    executar: true,
    arquivosDeCodigo: 1,
    totais: { arquivosDeTeste: 1, testesEstimados: 2, testesIgnorados: 0, arquivosSemAssercao: 0 },
    motivoSemExecucao: null,
    comando: { comando: 'npm test', origem: 'scripts.test' },
    execucao: { codigo: 0, testesExecutados: 2 },
    prova: {
      executada: true,
      invalidaPor: null,
      sentinela: { passou: true },
      baseFinal: { passou: true },
      mutantes: [mutante('detectado')],
      orcamento: { solicitado: 10, padrao: 10, candidatos: 1, utilizados: 1, reduzido: false },
      escopo: { regra: 'pastas-de-codigo-fonte' },
    },
  };
  if (tipo === 'bloqueado') {
    u.execucao = { codigo: 1, testesExecutados: 2 };
    u.prova = null;
  }
  if (tipo === 'inconclusivo') u.prova.mutantes = [mutante('não detectado')];
  return { ...u, ...extra };
}

const agregar = (unidades, opcoes = {}) => decidirPorUnidade({ unidades, provaDesligada: false, comparacao: null, base: undefined, origemDoOrcamento: 'padrão do motor', ...opcoes });
const ignorada = (caminho) => sintetica(caminho, 'aprovado', { executar: false, motivoSemExecucao: 'sem código-fonte próprio', execucao: null, prova: null, comando: null });

test('agregação: aprovado só se todas as unidades com código forem aprovadas', () => {
  const r = agregar([sintetica('a'), sintetica('b')]);
  assert.equal(r.decisao, 'aprovado');
  assert.deepEqual(r.porUnidade.map((p) => p.decisao), ['aprovado', 'aprovado']);
  assert.ok(r.motivos.some((m) => /Todas as 2 unidade\(s\) com código foram aprovadas/.test(m)));
  assert.equal(r.motivos.filter((m) => /Aprovado significa que/.test(m)).length, 1, 'a frase de aprovado aparece uma vez só');
  assert.equal(r.escopo.tipo, 'projeto-por-unidade');
});

test('agregação: uma unidade inconclusiva deixa o projeto inconclusivo, apontando a unidade', () => {
  const r = agregar([sintetica('a'), sintetica('b', 'inconclusivo')]);
  assert.equal(r.decisao, 'inconclusivo');
  assert.deepEqual(r.porUnidade.map((p) => p.decisao), ['aprovado', 'inconclusivo']);
  assert.match(r.motivos[0], /1 de 2 unidade\(s\) inconclusiva\(s\): b \(Node\.js\)/);
  assert.ok(r.motivos.some((m) => /^Unidade b \(Node\.js\): .*sobreviveram/.test(m)));
});

test('agregação: uma unidade bloqueada bloqueia o projeto, mesmo com outra inconclusiva e outra aprovada', () => {
  const r = agregar([sintetica('a', 'inconclusivo'), sintetica('b', 'bloqueado'), sintetica('c')]);
  assert.equal(r.decisao, 'bloqueado');
  assert.deepEqual(r.porUnidade.map((p) => p.decisao), ['inconclusivo', 'bloqueado', 'aprovado']);
  assert.match(r.motivos[0], /1 de 3 unidade\(s\) bloqueada\(s\): b \(Node\.js\)/);
});

test('agregação: sem nenhuma unidade com código executada, é inconclusivo, nunca aprovado', () => {
  for (const unidades of [[], [ignorada('a')]]) {
    const r = agregar(unidades);
    assert.equal(r.decisao, 'inconclusivo');
    assert.ok(r.motivos.some((m) => /Nenhuma unidade com código-fonte foi executada/.test(m)));
  }
});

test('agregação: unidade sem código é ignorada e declarada, sem impedir a aprovação das demais', () => {
  const r = agregar([sintetica('a'), ignorada('docs')]);
  assert.equal(r.decisao, 'aprovado');
  assert.ok(r.naoVerificado.some((n) => /Unidade docs \(Node\.js\): ignorada, sem código-fonte próprio/.test(n)));
  assert.ok(r.motivos.some((m) => /1 unidade\(s\) sem código-fonte próprio foram ignoradas e declaradas no relatório: docs \(Node\.js\)/.test(m)));
  assert.match(r.escopo.descricao, /Não cobre as unidades sem código: docs \(Node\.js\)/);
});

test('agregação: unidade sem comando de teste, critério reduzido e --sem-prova nunca aprovam', () => {
  const semComando = sintetica('a', 'aprovado', { comando: null, execucao: null, prova: null });
  assert.equal(agregar([sintetica('b'), semComando]).decisao, 'inconclusivo');

  const reduzido = sintetica('a');
  reduzido.prova.orcamento = { solicitado: 3, padrao: 10, candidatos: 6, utilizados: 3, reduzido: true };
  const r = agregar([sintetica('b'), reduzido], { origemDoOrcamento: 'linha de comando' });
  assert.equal(r.decisao, 'inconclusivo');
  assert.ok(r.motivos.some((m) => /^Unidade a \(Node\.js\): .*critério reduzido pela configuração \(pela linha de comando, com --mutantes\)/.test(m)), r.motivos.join(' | '));

  const semProva = agregar([sintetica('a', 'aprovado', { prova: null })], { provaDesligada: true });
  assert.equal(semProva.decisao, 'inconclusivo');
});

test('agregação: a comparação com a base é global e entra uma vez só', () => {
  const falha = agregar([sintetica('a'), sintetica('b')], { base: 'main', comparacao: { ok: false, erro: 'sem git' } });
  assert.equal(falha.decisao, 'inconclusivo');
  assert.equal(falha.motivos.filter((m) => /comparação com a base "main" não pôde ser feita/.test(m)).length, 1);
  const suspeita = agregar([sintetica('a'), sintetica('b')], { base: 'main', comparacao: { ok: true, suspeitas: [{}] } });
  assert.equal(suspeita.decisao, 'inconclusivo');
  const limpa = agregar([sintetica('a'), sintetica('b')], { base: 'main', comparacao: { ok: true, suspeitas: [] } });
  assert.equal(limpa.decisao, 'aprovado');
});

// Configuração: a chave "unidades"

test('contraprova.json: "unidades" liga o caminho da unidade ao comando e valida como as outras chaves', () => {
  const ok = validarConfiguracao(JSON.stringify({ esquema: 1, unidades: { 'servicos/api': { comandoDeTeste: 'python -m unittest', ecossistema: 'python' }, '.': { comandoDeTeste: 'npm test' } } }));
  assert.equal(ok.ok, true, ok.erro);
  assert.deepEqual(ok.dados.unidades, { 'servicos/api': { comandoDeTeste: 'python -m unittest', ecossistema: 'python' }, '.': { comandoDeTeste: 'npm test' } });
  assert.equal(ok.dados.comandoDeTeste, null);

  const erro = (unidades, extra = {}) => validarConfiguracao(JSON.stringify({ esquema: 1, unidades, ...extra }));
  for (const caminho of ['../fora', '/abs', 'a/', 'a\\b', 'a//b', './a', '', 'C:/x']) {
    const r = erro({ [caminho]: { comandoDeTeste: 'x' } });
    assert.equal(r.ok, false, `caminho ${JSON.stringify(caminho)} deveria ser inválido`);
    assert.match(r.erro, /caminho de unidade inválido/);
  }
  assert.match(erro({ a: { comandoDeTeste: 'x', cmd: 'y' } }).erro, /chave desconhecida "cmd" em "unidades"/);
  assert.match(erro({ a: { comandoDeTeste: '   ' } }).erro, /comandoDeTeste precisa ser um texto não vazio/);
  assert.match(erro({ a: {} }).erro, /comandoDeTeste precisa ser um texto não vazio/);
  assert.match(erro({ a: { comandoDeTeste: 'x', ecossistema: 3 } }).erro, /ecossistema precisa ser o id/);
  assert.match(erro({ a: 'npm test' }).erro, /precisa ser um objeto com "comandoDeTeste"/);
  assert.match(erro([]).erro, /"unidades" precisa ser um objeto/);
  assert.match(erro(null).erro, /"unidades" precisa ser um objeto/);
  assert.match(erro({ a: { comandoDeTeste: 'x' } }, { comandoDeTeste: 'npm test' }).erro, /não podem ser usados juntos/);
});

// Plano de execução (estático)

test('plano: cada ecossistema de cada unidade é uma unidade de execução, e só a que tem código-fonte próprio é executada', () => {
  const p = investigar(ex('monorepo-aprovado')).execucaoPorUnidade;
  assert.equal(p.porUnidade, true);
  assert.deepEqual(
    p.unidades.map((u) => [u.caminho, u.ecossistema, u.executar, u.arquivosDeCodigo]),
    [
      ['.', 'node', false, 0],
      ['packages/calc', 'node', true, 1],
      ['packages/docs', 'node', false, 0],
      ['servicos/util', 'python', true, 1],
    ],
  );
  assert.equal(p.unidades.find((u) => u.caminho === 'packages/calc').comandoDeTeste.comando, 'npm test');
  assert.match(p.unidades.find((u) => u.caminho === 'packages/docs').motivoSemExecucao, /sem código-fonte de Node\.js próprio/);
});

test('plano: projeto de uma unidade só (a raiz) não pede execução por unidade', () => {
  for (const nome of ['correto', 'python-unittest', 'teste-fraco']) {
    const p = investigar(ex(nome)).execucaoPorUnidade;
    assert.equal(p.porUnidade, false, nome);
  }
  const r = cliJson(['verificar', ex('correto'), '--sem-prova']);
  assert.equal(r.json.modoDeExecucao.tipo, 'comando-unico');
  assert.equal(r.json.unidades, null);
});

test('plano: cada arquivo é de uma unidade só, a mais profunda que o contém', () => {
  const dir = criarProjeto({
    'package.json': PACKAGE_JSON_TESTE,
    'src/raiz.js': 'export const a = 1;\n',
    'packages/b/package.json': PACKAGE_JSON_TESTE,
    'packages/b/src/b.js': 'export const b = 2;\n',
    'packages/b/inner/package.json': PACKAGE_JSON_TESTE,
    'packages/b/inner/src/i.js': 'export const i = 3;\n',
    'packages/b/inner/src/j.js': 'export const j = 4;\n',
  });
  const p = investigar(dir).execucaoPorUnidade;
  assert.deepEqual(
    p.unidades.map((u) => [u.caminho, u.arquivosDeCodigo, u.aninhadas]),
    [
      ['.', 1, ['packages/b', 'packages/b/inner']],
      ['packages/b', 1, ['packages/b/inner']],
      ['packages/b/inner', 2, []],
    ],
  );
});

// Execução de verdade

test('monorepo aprovado: cada unidade roda a própria suíte com o adaptador dela, com prova própria, e o projeto é aprovado', comPython, () => {
  const antes = hashDaArvore(ex('monorepo-aprovado'));
  const r = cliJson(['verificar', ex('monorepo-aprovado')]);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.equal(hashDaArvore(ex('monorepo-aprovado')), antes, 'o projeto original não pode mudar');
  assert.equal(r.json.decisao, 'aprovado');
  assert.equal(r.json.modoDeExecucao.tipo, 'por-unidade');
  assert.deepEqual(decisoes(r.json), {
    '.:node': 'ignorada',
    'packages/calc:node': 'aprovado',
    'packages/docs:node': 'ignorada',
    'servicos/util:python': 'aprovado',
  });
  const calc = r.json.unidades.find((u) => u.caminho === 'packages/calc');
  const util = r.json.unidades.find((u) => u.caminho === 'servicos/util');
  assert.equal(calc.comandoDeTeste.comando, 'npm test');
  assert.match(util.comandoDeTeste.comando, /python3? -m unittest$/);
  assert.ok(calc.prova.executada && util.prova.executada);
  assert.ok(calc.prova.mutantes.length > 0 && calc.prova.mutantes.every((m) => m.arquivo === 'packages/calc/src/calc.js' && m.ecossistema === 'node'));
  assert.ok(util.prova.mutantes.length > 0 && util.prova.mutantes.every((m) => m.arquivo === 'servicos/util/util.py' && m.ecossistema === 'python'));
  assert.equal(calc.prova.escopo.unidade, 'packages/calc');
  assert.equal(calc.prova.orcamento.padrao, 10);
  assert.equal(util.execucaoDosTestes.codigoDeSaida, 0);
  // Cada execução fica ligada à unidade dela.
  assert.deepEqual(
    r.json.execucoes.filter((e) => e.tipo === 'testes').map((e) => [e.unidade, e.ecossistema]),
    [['packages/calc', 'node'], ['servicos/util', 'python']],
  );
  assert.ok(r.json.execucoes.filter((e) => e.tipo === 'sentinela').length === 2, 'uma sentinela por unidade com prova');
  // A unidade sem código é declarada, não calada.
  const docs = r.json.unidades.find((u) => u.caminho === 'packages/docs');
  assert.equal(docs.executada, false);
  assert.match(docs.motivoSemExecucao, /sem código-fonte/);
  assert.ok(r.json.naoVerificado.some((n) => /Unidade packages\/docs \(Node\.js\): ignorada/.test(n)));
  assert.equal(r.json.prova.porUnidade, true);
  assert.equal(r.json.prova.resumo.total, calc.prova.mutantes.length + util.prova.mutantes.length);
  const md = lerMd(r);
  assert.match(md, /## Unidades de execução/);
  assert.match(md, /### `packages\/calc` \(Node\.js\)/);
  assert.match(md, /### `servicos\/util` \(Python\)/);
  assert.match(md, /- Decisão da unidade: APROVADA\./);
  assert.match(md, /Ignorada: sem código-fonte de Node\.js próprio/);
  assert.match(md, /#### Prova de eficácia dos testes/);
  assert.match(md, /\| `packages\/calc` \| Node\.js \| 1 arquivo\(s\) \| `npm test` \| passaram \| 6 de 6 válidos detectados \| APROVADA \|/);
});

test('monorepo com uma unidade de teste fraco: inconclusivo, apontando a unidade; a unidade boa continua aprovada', comPython, () => {
  const r = cliJson(['verificar', ex('monorepo-teste-fraco')]);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo');
  assert.deepEqual(decisoes(r.json), { '.:node': 'ignorada', 'packages/calc:node': 'aprovado', 'servicos/util:python': 'inconclusivo' });
  assert.match(r.json.motivos[0], /1 de 2 unidade\(s\) inconclusiva\(s\): servicos\/util \(Python\)/);
  const util = r.json.unidades.find((u) => u.caminho === 'servicos/util');
  assert.equal(util.execucaoDosTestes.codigoDeSaida, 0, 'os testes da unidade fraca passam');
  assert.equal(util.prova.resumo.detectados, 0);
  assert.ok(util.prova.resumo.naoDetectados > 0);
  assert.ok(util.motivos.some((m) => /sobreviveram/.test(m)));
  const md = lerMd(r);
  assert.match(md, /- Decisão da unidade: INCONCLUSIVA\./);
  assert.match(md, /servicos\/util\/util\.py:\d+`: `.*` virou/);
});

test('monorepo com uma unidade de teste falhando: bloqueado, e as demais unidades continuam executadas e decididas', () => {
  const r = cliJson(['verificar', ex('monorepo-teste-falhando')]);
  assert.equal(r.codigo, 1, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'bloqueado');
  assert.deepEqual(decisoes(r.json), {
    '.:node': 'ignorada',
    'packages/fraco:node': 'inconclusivo',
    'packages/ok:node': 'aprovado',
    'packages/quebrado:node': 'bloqueado',
  });
  assert.match(r.json.motivos[0], /1 de 3 unidade\(s\) bloqueada\(s\): packages\/quebrado \(Node\.js\)/);
  const quebrado = r.json.unidades.find((u) => u.caminho === 'packages/quebrado');
  assert.notEqual(quebrado.execucaoDosTestes.codigoDeSaida, 0);
  assert.equal(quebrado.prova, null, 'unidade bloqueada não faz a prova');
  const ok = r.json.unidades.find((u) => u.caminho === 'packages/ok');
  assert.ok(ok.prova.executada, 'a unidade boa foi executada e provada mesmo com outra bloqueada');
});

test('o orçamento de defeitos vale por unidade: cada unidade com código recebe defeitos, e o total passa do padrão', () => {
  const dir = monorepoNode();
  const r = cliJson(['verificar', dir]);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.deepEqual(decisoes(r.json), { '.:node': 'ignorada', 'packages/a:node': 'aprovado', 'packages/b:node': 'aprovado' });
  const [a, b] = ['packages/a', 'packages/b'].map((c) => r.json.unidades.find((u) => u.caminho === c));
  assert.equal(a.prova.mutantes.length, 6);
  assert.equal(b.prova.mutantes.length, 6);
  assert.equal(a.prova.orcamento.utilizados, 6);
  assert.equal(a.prova.orcamento.solicitado, 10);
  assert.equal(r.json.prova.mutantes.length, 12, 'um orçamento compartilhado de 10 daria 10 no total');
  assert.ok(a.prova.mutantes.every((m) => m.arquivo === 'packages/a/src/calc.js'));
  assert.ok(b.prova.mutantes.every((m) => m.arquivo === 'packages/b/src/calc.js'));
});

test('orçamento reduzido (--mutantes) vale por unidade, é declarado em cada uma e nunca aprova', () => {
  const dir = monorepoNode();
  const r = cliJson(['verificar', dir, '--mutantes', '3']);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo');
  for (const c of ['packages/a', 'packages/b']) {
    const u = r.json.unidades.find((x) => x.caminho === c);
    assert.equal(u.prova.mutantes.length, 3, `cada unidade recebe os seus 3 defeitos (${c})`);
    assert.equal(u.prova.orcamento.reduzido, true);
    assert.equal(u.decisao, 'inconclusivo');
    assert.ok(u.motivos.some((m) => /critério reduzido pela configuração \(pela linha de comando, com --mutantes\)/.test(m)), u.motivos.join(' | '));
  }
  assert.match(lerMd(r), /\*\*Critério reduzido: a decisão nunca é aprovada\.\*\*/);
  assert.match(lerMd(r), /Volte ao número padrão de defeitos/);
});

test('--sem-prova com unidades nunca aprova', () => {
  const r = cliJson(['verificar', monorepoNode(), '--sem-prova']);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo');
  assert.ok(r.json.unidades.filter((u) => u.executada).every((u) => u.decisao === 'inconclusivo' && u.prova === null));
});

test('a raiz com código e uma unidade aninhada: cada uma recebe defeitos só nos arquivos que possui', () => {
  const dir = criarProjeto({
    'package.json': PACKAGE_JSON_TESTE,
    'src/calc.js': CALC,
    'test/calc.test.js': CALC_TESTE,
    ...unidadeNode('packages/b'),
  });
  const r = cliJson(['verificar', dir]);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  const raiz = r.json.unidades.find((u) => u.caminho === '.');
  const b = r.json.unidades.find((u) => u.caminho === 'packages/b');
  assert.ok(raiz.prova.mutantes.length > 0 && raiz.prova.mutantes.every((m) => m.arquivo === 'src/calc.js'), 'a raiz não recebe defeitos dos arquivos da unidade');
  assert.ok(b.prova.mutantes.length > 0 && b.prova.mutantes.every((m) => m.arquivo === 'packages/b/src/calc.js'));
});

test('comando único no contraprova.json: as unidades não são executadas separadamente e o relatório diz isso', () => {
  const dir = copiarExemplo('monorepo-aprovado');
  fs.writeFileSync(path.join(dir, 'contraprova.json'), JSON.stringify({ esquema: 1, comandoDeTeste: 'node -e "process.exit(0)"' }));
  const r = cliJson(['verificar', dir]);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.modoDeExecucao.tipo, 'comando-unico');
  assert.match(r.json.modoDeExecucao.motivo, /comandoDeTeste no contraprova\.json/);
  assert.equal(r.json.unidades, null);
  assert.ok(r.json.naoVerificado.some((i) => /Unidades de monorepo encontradas \(\d\): não executadas separadamente \(comando único do comandoDeTeste no contraprova\.json\)/.test(i)));
});

test('"unidades" com caminho inexistente ou ecossistema ambíguo é erro de uso (saída 3), não é ignorado', () => {
  const inexistente = copiarExemplo('monorepo-aprovado');
  fs.writeFileSync(path.join(inexistente, 'contraprova.json'), JSON.stringify({ esquema: 1, unidades: { 'packages/nao-existe': { comandoDeTeste: 'x' } } }));
  const a = cli(['verificar', inexistente]);
  assert.equal(a.codigo, 3, a.stdout + a.stderr);
  assert.match(a.stderr, /a unidade "packages\/nao-existe" de "unidades" não existe/);

  const ambiguo = copiarExemplo('multi-node-python');
  fs.writeFileSync(path.join(ambiguo, 'contraprova.json'), JSON.stringify({ esquema: 1, unidades: { '.': { comandoDeTeste: 'python -m unittest' } } }));
  const b = cli(['verificar', ambiguo]);
  assert.equal(b.codigo, 3, b.stdout + b.stderr);
  assert.match(b.stderr, /tem mais de um ecossistema \(node, python\): diga qual com a chave "ecossistema"/);

  const semEco = copiarExemplo('multi-node-python');
  fs.writeFileSync(path.join(semEco, 'contraprova.json'), JSON.stringify({ esquema: 1, unidades: { '.': { comandoDeTeste: 'x', ecossistema: 'go' } } }));
  const c = cli(['verificar', semEco]);
  assert.equal(c.codigo, 3, c.stdout + c.stderr);
  assert.match(c.stderr, /não tem o ecossistema "go"/);
});

test('"unidades" no contraprova.json muda o comando da unidade e aparece na configuração do relatório', () => {
  const dir = monorepoNode();
  fs.writeFileSync(
    path.join(dir, 'contraprova.json'),
    JSON.stringify({ esquema: 1, unidades: { 'packages/a': { comandoDeTeste: 'node --test --test-reporter=tap' } } }),
  );
  const r = cliJson(['verificar', dir, '--sem-prova']);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  const a = r.json.unidades.find((u) => u.caminho === 'packages/a');
  const b = r.json.unidades.find((u) => u.caminho === 'packages/b');
  assert.equal(a.comandoDeTeste.comando, 'node --test --test-reporter=tap');
  assert.match(a.comandoDeTeste.origem, /contraprova\.json \(unidades\)/);
  assert.equal(b.comandoDeTeste.comando, 'npm test');
  assert.deepEqual(r.json.configuracao.valores.unidades.valor, { 'packages/a': { comandoDeTeste: 'node --test --test-reporter=tap' } });
  assert.match(lerMd(r), /\| comando por unidade \| `packages\/a`: `node --test --test-reporter=tap` \| contraprova\.json \|/);
});

test('unidade sem comando de teste detectado é inconclusiva e o relatório diz como informar um', () => {
  const dir = monorepoNode({ 'servicos/x/pyproject.toml': '[project]\nname = "x"\nversion = "0.0.0"\n', 'servicos/x/x.py': 'def f(a):\n    return a + 1\n' });
  const r = cliJson(['verificar', dir, '--sem-prova']);
  assert.equal(r.codigo, 2);
  const x = r.json.unidades.find((u) => u.caminho === 'servicos/x');
  assert.equal(x.decisao, 'inconclusivo');
  assert.equal(x.comandoDeTeste, null);
  assert.ok(r.json.avisos.some((a) => /Unidade servicos\/x \(Python\): sem comando de teste detectado e sem comando em "unidades"/.test(a)), r.json.avisos.join(' | '));
});

test('com --base, os defeitos de cada unidade caem nos arquivos alterados dela, e a unidade sem alteração usa a amostra dela', () => {
  const dir = monorepoNode();
  iniciarRepositorio(dir);
  commitar(dir, 'base');
  fs.appendFileSync(path.join(dir, 'packages', 'a', 'src', 'calc.js'), '\nexport function dobro(n) {\n  return n + n;\n}\n');
  const r = cliJson(['verificar', dir, '--base', 'HEAD']);
  const a = r.json.unidades.find((u) => u.caminho === 'packages/a');
  const b = r.json.unidades.find((u) => u.caminho === 'packages/b');
  assert.equal(a.prova.escopo.regra, 'linhas-alteradas', r.stdout + r.stderr);
  assert.deepEqual(a.prova.escopo.arquivos, ['packages/a/src/calc.js']);
  assert.equal(b.prova.escopo.regra, 'pastas-de-codigo-fonte');
  assert.match(b.prova.escopo.observacao, /Nenhum arquivo foi alterado em relação à base/);
  assert.ok(b.prova.mutantes.length > 0, 'a unidade sem alteração também recebe defeitos');
  // O teste não cobre "dobro": o defeito novo sobrevive e a unidade fica inconclusiva, apontada.
  assert.equal(a.decisao, 'inconclusivo');
  assert.equal(r.json.decisao, 'inconclusivo');
  assert.equal(r.codigo, 2);
});

test('"provar" por unidade: só a prova, uma por unidade, sem decisão', () => {
  const r = cliJson(['provar', monorepoNode(), '--mutantes', '2']);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.equal(r.json.decisao, null);
  assert.equal(r.json.modoDeExecucao.tipo, 'por-unidade');
  const executadas = r.json.unidades.filter((u) => u.executada);
  assert.equal(executadas.length, 2);
  for (const u of executadas) {
    assert.equal(u.prova.mutantes.length, 2);
    assert.equal(u.decisao, null);
    assert.equal(u.execucaoDosTestes, null, 'provar não executa a suíte principal');
  }
});

test('"iniciar" num projeto com unidades grava comandoDeTeste null de propósito e lista o comando de cada unidade', () => {
  const dir = monorepoNode();
  const r = cli(['iniciar', dir]);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'contraprova.json'), 'utf8')).comandoDeTeste, null);
  assert.match(r.stdout, /Comando de teste: um por unidade/);
  assert.match(r.stdout, /packages\/a \(Node\.js\): npm test/);
  assert.match(r.stdout, /raiz \(Node\.js\): sem código-fonte próprio, será ignorada/);
  assert.match(r.stdout, /"comandoDeTeste": null de propósito/);
  // O arquivo gravado pelo iniciar mantém a execução por unidade.
  const v = cliJson(['verificar', dir, '--sem-prova']);
  assert.equal(v.json.modoDeExecucao.tipo, 'por-unidade');
});

test('um módulo Go dentro de um monorepo Node.js roda com o adaptador do Go, na pasta dele', comGo, () => {
  const dir = monorepoNode({
    'servicos/calc/go.mod': lerExemplo('go-correto', 'go.mod'),
    'servicos/calc/calc.go': lerExemplo('go-correto', 'calc.go'),
    'servicos/calc/calc_test.go': lerExemplo('go-correto', 'calc_test.go'),
  });
  const r = cliJson(['verificar', dir]);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  const go = r.json.unidades.find((u) => u.ecossistema.id === 'go');
  assert.equal(go.caminho, 'servicos/calc');
  assert.equal(go.comandoDeTeste.comando, 'go test -v ./...');
  assert.equal(go.decisao, 'aprovado');
  assert.ok(go.prova.mutantes.length > 0 && go.prova.mutantes.every((m) => m.arquivo === 'servicos/calc/calc.go' && m.ecossistema === 'go'));
  assert.deepEqual(decisoes(r.json), { '.:node': 'ignorada', 'packages/a:node': 'aprovado', 'packages/b:node': 'aprovado', 'servicos/calc:go': 'aprovado' });
});

// Ecossistema reconhecido só pelo nome (sem adaptador), com código-fonte: não há evidência, então nunca aprova

const CARGO = '[package]\nname = "x"\nversion = "0.1.0"\n';

test('unidade Rust (só reconhecida pelo nome) com código-fonte impede aprovar e é citada, com a dica de "unidades"', () => {
  const r = cliJson(['verificar', monorepoNode({ 'nativo/Cargo.toml': CARGO, 'nativo/src/main.rs': 'fn main() {}\n' })]);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo');
  const nativo = r.json.unidades.find((u) => u.caminho === 'nativo');
  assert.ok(nativo, 'a unidade nativo aparece no relatório');
  assert.equal(nativo.ecossistema.id, 'rust');
  assert.equal(nativo.executada, true);
  assert.equal(nativo.semAdaptador, true);
  assert.equal(nativo.decisao, 'inconclusivo');
  assert.equal(nativo.execucaoDosTestes, null);
  assert.ok(r.json.motivos.some((m) => /Unidade nativo \(Rust\)/.test(m) && /sem adaptador/.test(m) && /"unidades".*contraprova\.json.*genérico/.test(m)), r.json.motivos.join(' | '));
  assert.ok(r.json.naoVerificado.some((n) => /Unidade nativo \(Rust\)/.test(n)), r.json.naoVerificado.join(' | '));
  assert.match(r.json.escopo.descricao, /3 unidade\(s\) com código/);
  assert.equal(r.json.unidades.find((u) => u.caminho === 'packages/a').decisao, 'aprovado');
});

test('Rust sozinho numa subpasta, sem nenhuma outra unidade com código, também não aprova nem some', () => {
  const dir = criarProjeto({ 'nativo/Cargo.toml': CARGO, 'nativo/src/main.rs': 'fn main() {}\n', 'LEIAME.md': 'x\n' });
  const r = cliJson(['verificar', dir]);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.unidades.find((u) => u.caminho === 'nativo').decisao, 'inconclusivo');
});

test('Rust na raiz junto de um monorepo: inconclusivo, citando a raiz', () => {
  const r = cliJson(['verificar', monorepoNode({ 'Cargo.toml': CARGO, 'src/main.rs': 'fn main() {}\n' }), '--sem-prova']);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  const raiz = r.json.unidades.find((u) => u.caminho === '.' && u.ecossistema.id === 'rust');
  assert.equal(raiz.decisao, 'inconclusivo');
  assert.ok(r.json.motivos.some((m) => /Unidade raiz \(Rust\)/.test(m)), r.json.motivos.join(' | '));
});

test('pasta com marcador de um adaptador sem código dele, mas com código Rust, não é ignorada', () => {
  const r = cliJson(['verificar', monorepoNode({ 'packages/docs/package.json': PACKAGE_JSON_TESTE, 'packages/docs/Cargo.toml': CARGO, 'packages/docs/src/lib.rs': 'pub fn f() {}\n' }), '--sem-prova']);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.unidades.find((u) => u.caminho === 'packages/docs' && u.ecossistema.id === 'node').decisao, 'ignorada');
  assert.equal(r.json.unidades.find((u) => u.caminho === 'packages/docs' && u.ecossistema.id === 'rust').decisao, 'inconclusivo');
});

test('Rust sem arquivo de código (só o Cargo.toml) é declarado como ignorado, sem bloquear a aprovação do resto', () => {
  const r = cliJson(['verificar', monorepoNode({ 'nativo/Cargo.toml': CARGO }), '--sem-prova']);
  const nativo = r.json.unidades.find((u) => u.caminho === 'nativo');
  assert.equal(nativo.decisao, 'ignorada');
  assert.equal(nativo.executada, false);
});

test('comando de "unidades" para a unidade Rust roda pelo adaptador genérico e mesmo assim nunca aprova; falhando, bloqueia', () => {
  const dir = monorepoNode({ 'nativo/Cargo.toml': CARGO, 'nativo/src/main.rs': 'fn main() {}\n' });
  const arquivo = path.join(dir, 'contraprova.json');
  const escrever = (comando) => fs.writeFileSync(arquivo, JSON.stringify({ esquema: 1, unidades: { nativo: { comandoDeTeste: comando, ecossistema: 'rust' } } }));
  escrever('node -e "process.exit(0)"');
  const r = cliJson(['verificar', dir]);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  const nativo = r.json.unidades.find((u) => u.caminho === 'nativo');
  assert.equal(nativo.execucaoDosTestes.codigoDeSaida, 0);
  assert.equal(nativo.decisao, 'inconclusivo');
  assert.equal(nativo.prova.executada, false);
  escrever('node -e "process.exit(3)"');
  assert.equal(cliJson(['verificar', dir]).codigo, 1);
});
