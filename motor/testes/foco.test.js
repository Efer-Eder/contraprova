// Foco na alteração: escolha automática da base git e defeitos só nas linhas alteradas. Cada teste cria um
// repositório git temporário com commits (os exemplos versionados não podem ter .git) e roda a CLI de verdade.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PACKAGE_JSON_TESTE, cli, cliJson, commitar, criarProjeto, git, iniciarRepositorio } from './ajuda.js';
import { detectarBranchPadrao, escolherBaseAutomatica } from '../src/base.js';
import { compararComBase } from '../src/comparar.js';
import { candidatosDoTexto, coletarCandidatos } from '../src/provar.js';
import { ADAPTADORES, adaptadorPorId } from '../src/ecossistemas/index.js';
import { detectarMotor, inspecionarImagem } from '../src/isolamento.js';

const CALC = 'export function soma(a, b) {\n  return a + b;\n}\n\nexport function ehPar(n) {\n  return n % 2 === 0;\n}\n';
// "soma" é bem testada. "ehPar" é chamada sem nenhuma asserção: uma amostra do projeto inteiro acharia lacuna nela.
const TESTE_CALC =
  "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { soma, ehPar } from '../src/calc.js';\n" +
  "test('soma', () => {\n  assert.equal(soma(2, 3), 5);\n  assert.equal(soma(0, 0), 0);\n});\n" +
  "test('ehPar roda', () => {\n  ehPar(4);\n});\n";
const DOBRO = '\nexport function dobro(n) {\n  return n + n;\n}\n';
const TESTE_DOBRO =
  "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { dobro } from '../src/calc.js';\n" +
  "test('dobro', () => {\n  assert.equal(dobro(3), 6);\n  assert.equal(dobro(0), 0);\n  assert.equal(dobro(5), 10);\n});\n";
const TRIPLO = '\nexport function triplo(n) {\n  return n + n + n;\n}\n';
const TESTE_TRIPLO_FRACO =
  "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { triplo } from '../src/calc.js';\n" +
  "test('triplo devolve um número', () => {\n  assert.ok(typeof triplo(3) === 'number');\n});\n";

const gravar = (dir, rel, conteudo) => {
  const abs = path.join(dir, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, conteudo, 'utf8');
};
const acrescentar = (dir, rel, texto) => fs.appendFileSync(path.join(dir, ...rel.split('/')), texto, 'utf8');
const nLinhas = (texto) => texto.split('\n').length - 1;

/** Repositório com o projeto-base commitado na branch main. */
function repositorio(arquivos = {}) {
  const dir = criarProjeto({
    'package.json': PACKAGE_JSON_TESTE,
    '.gitignore': '.contraprova/\n',
    'src/calc.js': CALC,
    'test/calc.test.js': TESTE_CALC,
    ...arquivos,
  });
  iniciarRepositorio(dir);
  git(dir, 'symbolic-ref', 'HEAD', 'refs/heads/main');
  commitar(dir, 'chore: base');
  return dir;
}

const ramo = (dir, nome = 'feat/mudanca') => git(dir, 'checkout', '-q', '-b', nome);
const main = (dir) => git(dir, 'rev-parse', 'main').trim();

// ---------------------------------------------------------------------------------------------
// Escolha automática da base

test('branch de recurso: a base é o merge-base com a branch padrão, e a alteração bem testada é aprovada', () => {
  const dir = repositorio();
  ramo(dir);
  acrescentar(dir, 'src/calc.js', DOBRO);
  gravar(dir, 'test/dobro.test.js', TESTE_DOBRO);
  commitar(dir, 'feat: dobro');
  const r = cliJson(['verificar', dir]);
  assert.ok(r.json, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'aprovado', r.stdout);
  assert.equal(r.codigo, 0);
  const b = r.json.baseEscolhida;
  assert.equal(b.regra, 'branch-de-recurso');
  assert.equal(b.commit, main(dir));
  assert.match(b.explicacao, /merge-base com main \(commit [0-9a-f]{12}.*não é a padrão.*--base <ref>.*--sem-base/);
  assert.equal(r.json.comparacao.base, main(dir));
  assert.equal(r.json.escopo.tipo, 'alteracao');
  assert.equal(r.json.prova.escopo.regra, 'linhas-alteradas');
  // Os defeitos caem só nas linhas novas de src/calc.js (a partir da linha 8), nunca em "soma" nem em "ehPar".
  const primeiraNova = nLinhas(CALC) + 2;
  assert.ok(r.json.prova.mutantes.length > 0);
  for (const m of r.json.prova.mutantes) {
    assert.equal(m.arquivo, 'src/calc.js');
    assert.ok(m.linha >= primeiraNova, `defeito fora das linhas alteradas: ${m.arquivo}:${m.linha}`);
  }
  const md = fs.readFileSync(path.join(r.saida, 'relatorio.md'), 'utf8');
  assert.match(md, /Base: merge-base com main/);
  const texto = cli(['verificar', dir, '--saida', path.join(r.saida, 'txt')]);
  assert.match(texto.stdout, /Base: merge-base com main \(commit [0-9a-f]{12}/);
});

test('o foco vale só para a alteração: a lacuna antiga (ehPar) não derruba a alteração, e --projeto-inteiro a mostra em separado', () => {
  const dir = repositorio();
  ramo(dir);
  acrescentar(dir, 'src/calc.js', DOBRO);
  gravar(dir, 'test/dobro.test.js', TESTE_DOBRO);
  commitar(dir, 'feat: dobro');
  const so = cliJson(['verificar', dir]);
  assert.equal(so.json.decisao, 'aprovado');
  assert.equal(so.json.projetoInteiro, null);

  const r = cliJson(['verificar', dir, '--projeto-inteiro']);
  assert.ok(r.json, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'aprovado', 'a decisão principal é a da alteração');
  assert.equal(r.codigo, 0, 'o código de saída segue a decisão da alteração');
  assert.equal(r.json.escopo.tipo, 'alteracao');
  const pi = r.json.projetoInteiro;
  assert.equal(pi.decisao, 'inconclusivo', JSON.stringify(pi.motivos));
  assert.equal(pi.escopo.tipo, 'projeto-inteiro-amostra');
  assert.match(pi.rotulo, /separada da decisão da alteração/);
  const lacunas = pi.prova.mutantes.filter((m) => m.resultado === 'não detectado');
  assert.ok(lacunas.some((m) => m.linhaOriginal.includes('n % 2')), 'a lacuna é em ehPar, fora da alteração');
  // A prova da alteração não tocou em ehPar.
  assert.ok(r.json.prova.mutantes.every((m) => !m.linhaOriginal.includes('n % 2')));
  const md = fs.readFileSync(path.join(r.saida, 'relatorio.md'), 'utf8');
  assert.match(md, /## Avaliação do projeto inteiro \(por amostra\)/);
  assert.match(cli(['verificar', dir, '--projeto-inteiro', '--saida', path.join(r.saida, 'txt')]).stdout, /Projeto inteiro, por amostra \(avaliação separada\): INCONCLUSIVO/);
  assert.ok(r.json.execucoes.some((e) => e.avaliacao === 'projeto-inteiro'));
});

test('--projeto-inteiro sem base não tem efeito e diz isso', () => {
  const dir = repositorio();
  const r = cliJson(['verificar', dir, '--projeto-inteiro', '--sem-prova']);
  assert.equal(r.json.projetoInteiro, null);
  assert.ok(r.json.avisos.some((a) => /--projeto-inteiro não teve efeito: sem base/.test(a)), r.json.avisos.join(' | '));
  const fora = cli(['comparar', dir, '--base', 'HEAD', '--projeto-inteiro']);
  assert.equal(fora.codigo, 3);
  assert.match(fora.stderr, /só vale no comando "verificar"/);
});

test('alteração com teste fraco na linha nova é inconclusiva e a lacuna aponta a linha', () => {
  const dir = repositorio();
  ramo(dir);
  acrescentar(dir, 'src/calc.js', TRIPLO);
  gravar(dir, 'test/triplo.test.js', TESTE_TRIPLO_FRACO);
  commitar(dir, 'feat: triplo');
  const r = cliJson(['verificar', dir]);
  assert.ok(r.json, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo', r.stdout);
  assert.equal(r.codigo, 2);
  const linhaDoTriplo = CALC.split('\n').length + 2; // "  return n + n + n;"
  const lacunas = r.json.prova.mutantes.filter((m) => m.resultado === 'não detectado');
  assert.ok(lacunas.length > 0);
  assert.ok(lacunas.every((m) => m.arquivo === 'src/calc.js' && m.linha === linhaDoTriplo), JSON.stringify(lacunas));
  assert.match(cli(['verificar', dir, '--saida', path.join(r.saida, 'txt')]).stdout, new RegExp(`lacuna: src/calc\\.js:${linhaDoTriplo} `));
});

test('alteração só em documentação: inconclusivo, sem prova feita e dito com clareza (nunca aprovado)', () => {
  const dir = repositorio();
  ramo(dir);
  gravar(dir, 'README.md', '# Projeto\n\nTexto novo.\n');
  commitar(dir, 'docs: readme');
  const r = cliJson(['verificar', dir]);
  assert.ok(r.json, r.stdout + r.stderr);
  assert.equal(r.json.baseEscolhida.regra, 'branch-de-recurso');
  assert.equal(r.json.decisao, 'inconclusivo', r.stdout);
  assert.equal(r.codigo, 2);
  assert.equal(r.json.prova.executada, false);
  assert.equal(r.json.prova.escopo.regra, 'sem-codigo-alterado');
  assert.equal(r.json.escopo.tipo, 'alteracao-sem-prova');
  assert.match(r.json.motivos.join('\n'), /não tem código-fonte para provar \(mudou só: README\.md\).*Nenhuma prova de eficácia foi feita/);
  assert.match(r.json.naoVerificado.join('\n'), /Eficácia dos testes sobre a alteração: não medida/);
  assert.equal(r.json.execucoes.filter((e) => e.tipo.startsWith('mutante-')).length, 0);
});

test('alteração só de comentário no código-fonte também não tem o que provar', () => {
  const dir = repositorio();
  ramo(dir);
  gravar(dir, 'src/calc.js', `// Nota nova.\n${CALC}`);
  commitar(dir, 'docs: comentario');
  const r = cliJson(['verificar', dir]);
  assert.equal(r.json.decisao, 'inconclusivo', r.stdout);
  assert.equal(r.json.prova.escopo.regra, 'sem-codigo-alterado');
});

test('linha de código alterada sem nenhum ponto de mutação: inconclusivo (falta de medição), nunca aprovado', () => {
  const dir = repositorio();
  ramo(dir);
  acrescentar(dir, 'src/calc.js', "\nexport const NOME = 'calc';\n");
  commitar(dir, 'feat: nome');
  const r = cliJson(['verificar', dir]);
  assert.equal(r.json.decisao, 'inconclusivo', r.stdout);
  assert.equal(r.codigo, 2);
  assert.equal(r.json.prova.escopo.regra, 'alteracao-sem-pontos');
  assert.deepEqual(r.json.prova.escopo.semCandidatoNasLinhas, ['src/calc.js']);
  assert.match(r.json.motivos.join('\n'), /nenhuma linha alterada tem um ponto onde o motor sabe introduzir um defeito/);
});

test('só testes alterados: vale a amostra do projeto, com a observação no relatório', () => {
  const dir = repositorio();
  ramo(dir);
  gravar(dir, 'test/extra.test.js', "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { soma } from '../src/calc.js';\ntest('extra', () => {\n  assert.equal(soma(1, 1), 2);\n});\n");
  commitar(dir, 'test: extra');
  const r = cliJson(['verificar', dir]);
  assert.equal(r.json.prova.escopo.regra, 'pastas-de-codigo-fonte');
  assert.match(r.json.prova.escopo.observacao, /só mexe em testes/);
  assert.equal(r.json.escopo.tipo, 'projeto-inteiro-amostra');
});

test('árvore com mudanças não commitadas: a base é o HEAD e a alteração inclui arquivos novos não rastreados', () => {
  const dir = repositorio();
  gravar(dir, 'src/dobro.js', 'export function dobro(n) {\n  return n + n;\n}\n');
  gravar(dir, 'test/dobro.test.js', TESTE_DOBRO.replace('../src/calc.js', '../src/dobro.js'));
  const r = cliJson(['verificar', dir]);
  assert.ok(r.json, r.stdout + r.stderr);
  const b = r.json.baseEscolhida;
  assert.equal(b.regra, 'arvore-com-mudancas');
  assert.equal(b.ref, 'HEAD');
  assert.equal(b.commit, git(dir, 'rev-parse', 'HEAD').trim());
  assert.match(b.explicacao, /ainda não commitadas.*--base <ref>.*--sem-base/);
  assert.deepEqual(r.json.comparacao.arquivosDaAlteracao, ['src/dobro.js', 'test/dobro.test.js']);
  assert.equal(r.json.comparacao.linhasAlteradas['src/dobro.js'], 'todas');
  assert.equal(r.json.decisao, 'aprovado', r.stdout);
  assert.equal(r.json.prova.escopo.regra, 'linhas-alteradas');
  assert.deepEqual(r.json.prova.escopo.arquivos, ['src/dobro.js']);
});

test('árvore suja com linha modificada num arquivo rastreado: só a linha nova recebe defeito', () => {
  const dir = repositorio();
  gravar(dir, 'src/calc.js', CALC.replace('return a + b;', 'return b + a;'));
  const r = cliJson(['verificar', dir]);
  assert.equal(r.json.baseEscolhida.regra, 'arvore-com-mudancas');
  assert.deepEqual(r.json.comparacao.linhasAlteradas, { 'src/calc.js': [[2, 2]] });
  assert.ok(r.json.prova.mutantes.length > 0);
  assert.ok(r.json.prova.mutantes.every((m) => m.arquivo === 'src/calc.js' && m.linha === 2), JSON.stringify(r.json.prova.mutantes));
  assert.equal(r.json.decisao, 'aprovado', r.stdout);
});

test('--sem-base desliga a escolha automática: sem comparação e com o projeto inteiro por amostra', () => {
  const dir = repositorio();
  ramo(dir);
  acrescentar(dir, 'src/calc.js', DOBRO);
  gravar(dir, 'test/dobro.test.js', TESTE_DOBRO);
  commitar(dir, 'feat: dobro');
  const r = cliJson(['verificar', dir, '--sem-base']);
  assert.equal(r.json.baseEscolhida.regra, 'desligada');
  assert.equal(r.json.baseEscolhida.ref, null);
  assert.match(r.json.baseEscolhida.explicacao, /--sem-base desligou a escolha automática.*--base <ref>/);
  assert.equal(r.json.comparacao, null);
  assert.equal(r.json.opcoes.base, null);
  assert.equal(r.json.escopo.tipo, 'projeto-inteiro-amostra');
  assert.equal(r.json.decisao, 'inconclusivo', 'a lacuna antiga em ehPar aparece na amostra do projeto inteiro');
  assert.match(cli(['verificar', dir, '--sem-base', '--sem-prova', '--saida', path.join(r.saida, 'txt')]).stdout, /Base: Nenhuma base: --sem-base/);
});

test('--base explícito vence a escolha automática', () => {
  const dir = repositorio();
  ramo(dir);
  acrescentar(dir, 'src/calc.js', DOBRO);
  gravar(dir, 'test/dobro.test.js', TESTE_DOBRO);
  commitar(dir, 'feat: dobro');
  const meio = git(dir, 'rev-parse', 'HEAD').trim();
  acrescentar(dir, 'src/calc.js', TRIPLO);
  gravar(dir, 'test/triplo.test.js', TESTE_TRIPLO_FRACO);
  commitar(dir, 'feat: triplo');
  const r = cliJson(['verificar', dir, '--base', meio]);
  assert.equal(r.json.baseEscolhida.regra, 'explicita');
  assert.equal(r.json.baseEscolhida.commit, meio);
  assert.equal(r.json.comparacao.base, meio);
  // Só o triplo (a partir da base explícita) é alteração: o defeito cai nele e sobrevive.
  assert.ok(r.json.prova.mutantes.every((m) => m.linhaOriginal.includes('n + n + n')), JSON.stringify(r.json.prova.mutantes));
  assert.equal(r.json.decisao, 'inconclusivo');
});

test('na branch padrão com árvore limpa não há base: o relatório diz por quê e vale o projeto inteiro por amostra', () => {
  const dir = repositorio();
  const r = cliJson(['verificar', dir, '--sem-prova']);
  assert.equal(r.json.baseEscolhida.regra, 'nenhuma');
  assert.equal(r.json.baseEscolhida.ref, null);
  assert.match(r.json.baseEscolhida.motivo, /a branch atual é a padrão \(main\)/);
  assert.match(r.json.baseEscolhida.explicacao, /Para escolher uma, passe --base <ref>/);
  assert.equal(r.json.comparacao, null);
  const md = fs.readFileSync(path.join(r.saida, 'relatorio.md'), 'utf8');
  assert.match(md, /## Base da comparação/);
  assert.match(md, /a branch atual é a padrão \(main\)/);
});

test('fora de um repositório git, sem base e com o motivo', () => {
  const dir = criarProjeto({ 'package.json': PACKAGE_JSON_TESTE, 'src/calc.js': CALC, 'test/calc.test.js': TESTE_CALC });
  const r = cliJson(['verificar', dir, '--sem-prova']);
  assert.equal(r.json.baseEscolhida.regra, 'nenhuma');
  assert.match(r.json.baseEscolhida.motivo, /não está dentro de um repositório git/);
});

test('a linha de base gravada pelo iniciar vence as regras automáticas, mesmo com a árvore suja', () => {
  const dir = repositorio();
  const r0 = cli(['iniciar', dir]);
  assert.equal(r0.codigo, 0, r0.stdout + r0.stderr);
  acrescentar(dir, 'src/calc.js', DOBRO);
  gravar(dir, 'test/dobro.test.js', TESTE_DOBRO);
  const r = cliJson(['verificar', dir]);
  assert.equal(r.json.baseEscolhida.regra, 'linha-de-base');
  assert.equal(r.json.baseEscolhida.ref, 'refs/contraprova/base');
  assert.equal(r.json.comparacao.base, 'refs/contraprova/base');
  assert.equal(r.json.decisao, 'aprovado', r.stdout);
  assert.equal(r.json.prova.escopo.regra, 'linhas-alteradas');
});

test('o iniciar não faz a árvore parecer suja: logo depois dele, na branch padrão, não há base', () => {
  const dir = repositorio();
  const r0 = cli(['iniciar', dir, '--skill-claude']);
  assert.equal(r0.codigo, 0, r0.stdout + r0.stderr);
  git(dir, 'update-ref', '-d', 'refs/contraprova/base');
  assert.notEqual(git(dir, 'status', '--porcelain').trim(), '', 'o iniciar deixou arquivos novos na árvore');
  assert.equal(escolherBaseAutomatica(dir).regra, 'nenhuma');
});

test('escolherBaseAutomatica: master local, origin/HEAD e HEAD destacado', () => {
  const dir = repositorio();
  git(dir, 'branch', '-m', 'main', 'master');
  assert.equal(detectarBranchPadrao(dir).nome, 'master');
  ramo(dir, 'feat/x');
  acrescentar(dir, 'src/calc.js', DOBRO);
  commitar(dir, 'feat: dobro');
  const mb = git(dir, 'rev-parse', 'master').trim();
  assert.equal(escolherBaseAutomatica(dir).commit, mb);
  // HEAD destacado em cima da branch de recurso: não é a padrão, então vale o merge-base.
  git(dir, 'checkout', '-q', '--detach');
  assert.equal(escolherBaseAutomatica(dir).regra, 'branch-de-recurso');
  // origin/HEAD vence main e master: aponta para outra branch como padrão.
  git(dir, 'checkout', '-q', 'feat/x');
  git(dir, 'update-ref', 'refs/remotes/origin/trunk', mb);
  git(dir, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/trunk');
  const padrao = detectarBranchPadrao(dir);
  assert.equal(padrao.nome, 'trunk');
  assert.equal(padrao.origem, 'origin/HEAD');
});

test('a escolha da base só lê o repositório: nenhuma referência nem arquivo muda', () => {
  const dir = repositorio();
  ramo(dir);
  acrescentar(dir, 'src/calc.js', DOBRO);
  commitar(dir, 'feat: dobro');
  const antes = git(dir, 'for-each-ref').trim() + git(dir, 'status', '--porcelain');
  escolherBaseAutomatica(dir);
  assert.equal(git(dir, 'for-each-ref').trim() + git(dir, 'status', '--porcelain'), antes);
});

// ---------------------------------------------------------------------------------------------
// Linhas alteradas

test('compararComBase: intervalos de linhas adicionadas ou modificadas, incluindo vários trechos, remoções e não rastreados', () => {
  const dir = repositorio();
  const novo = ['export function soma(a, b) {', '  return b + a;', '}', '', 'export function ehPar(n) {', '  const resto = n % 2;', '  return resto === 0;', '}', ''].join('\n');
  gravar(dir, 'src/calc.js', novo);
  gravar(dir, 'src/novo.js', 'export const x = 1;\nexport const y = 2;\n');
  gravar(dir, '.contraprova/saida.txt', 'saida do motor');
  const c = compararComBase(dir, 'HEAD');
  assert.equal(c.ok, true);
  assert.deepEqual(c.linhasAlteradas, { 'src/calc.js': [[2, 2], [6, 7]], 'src/novo.js': 'todas' });
  assert.deepEqual(c.arquivosDaAlteracao, ['src/calc.js', 'src/novo.js']);
  assert.equal(c.arquivosNaoRastreados >= 1, true);
});

test('compararComBase: remoção pura de linhas não conta como linha alterada e o arquivo removido não entra', () => {
  const dir = repositorio();
  gravar(dir, 'src/calc.js', 'export function soma(a, b) {\n  return a + b;\n}\n');
  fs.rmSync(path.join(dir, 'test', 'calc.test.js'));
  const c = compararComBase(dir, 'HEAD');
  assert.deepEqual(c.linhasAlteradas, {});
  assert.deepEqual(c.arquivosDaAlteracao, ['src/calc.js']);
});

test('coletarCandidatos: a unidade só recebe as linhas alteradas dela (caminhos relativos à raiz)', () => {
  const dir = criarProjeto({
    'package.json': PACKAGE_JSON_TESTE,
    'packages/a/src/calc.js': CALC,
    'packages/b/src/calc.js': CALC,
  });
  const alteradas = {
    'packages/a/src/calc.js': [[2, 2]],
    'packages/b/src/calc.js': [[6, 6]],
  };
  const unidadeA = { caminho: 'packages/a', aninhadas: [] };
  const a = coletarCandidatos(dir, { arquivosAlterados: Object.keys(alteradas), linhasAlteradas: alteradas, adaptadores: [adaptadorPorId('node')], unidade: unidadeA });
  assert.equal(a.escopo.regra, 'linhas-alteradas');
  assert.deepEqual([...a.porArquivo.keys()], ['packages/a/src/calc.js']);
  assert.ok(a.porArquivo.get('packages/a/src/calc.js').every((c) => c.linha === 2));
  const b = coletarCandidatos(dir, { arquivosAlterados: Object.keys(alteradas), linhasAlteradas: alteradas, adaptadores: [adaptadorPorId('node')], unidade: { caminho: 'packages/b', aninhadas: [] } });
  assert.deepEqual([...b.porArquivo.keys()], ['packages/b/src/calc.js']);
  assert.ok(b.porArquivo.get('packages/b/src/calc.js').every((c) => c.linha === 6));
  assert.ok(candidatosDoTexto(CALC, ADAPTADORES.find((x) => x.id === 'node')).some((c) => c.linha === 2), 'o ponto da linha 2 existe sem o foco');
});

// ---------------------------------------------------------------------------------------------
// Monorepo (modo por unidade)

const RAIZ_COM_WORKSPACES = JSON.stringify({ name: 'm', version: '0.0.0', private: true, workspaces: ['packages/*'] });
const unidade = (pasta) => ({
  [`${pasta}/package.json`]: PACKAGE_JSON_TESTE.replace('"name": "p"', `"name": "${pasta.replace(/[^a-z]/g, '-')}"`),
  [`${pasta}/src/calc.js`]: CALC,
  [`${pasta}/test/calc.test.js`]: TESTE_CALC.replace('  ehPar(4);\n', '  assert.equal(ehPar(4), true);\n  assert.equal(ehPar(3), false);\n'),
});

function monorepo() {
  const dir = criarProjeto({ 'package.json': RAIZ_COM_WORKSPACES, '.gitignore': '.contraprova/\n', ...unidade('packages/a'), ...unidade('packages/b') });
  iniciarRepositorio(dir);
  git(dir, 'symbolic-ref', 'HEAD', 'refs/heads/main');
  commitar(dir, 'chore: base');
  return dir;
}

test('por unidade: cada unidade recebe defeitos só nas linhas alteradas dela, e a unidade sem mudança usa a amostra dela', () => {
  const dir = monorepo();
  ramo(dir);
  acrescentar(dir, 'packages/a/src/calc.js', DOBRO);
  gravar(dir, 'packages/a/test/dobro.test.js', TESTE_DOBRO);
  commitar(dir, 'feat(a): dobro');
  const r = cliJson(['verificar', dir]);
  assert.ok(r.json, r.stdout + r.stderr);
  assert.equal(r.json.baseEscolhida.regra, 'branch-de-recurso');
  const a = r.json.unidades.find((u) => u.caminho === 'packages/a');
  const b = r.json.unidades.find((u) => u.caminho === 'packages/b');
  assert.equal(a.prova.escopo.regra, 'linhas-alteradas', r.stdout);
  const primeiraNova = nLinhas(CALC) + 2;
  assert.ok(a.prova.mutantes.length > 0);
  for (const m of a.prova.mutantes) assert.ok(m.arquivo === 'packages/a/src/calc.js' && m.linha >= primeiraNova, `${m.arquivo}:${m.linha}`);
  assert.equal(b.prova.escopo.regra, 'pastas-de-codigo-fonte');
  assert.match(b.prova.escopo.observacao, /Nenhum arquivo foi alterado em relação à base/);
  assert.equal(a.decisao, 'aprovado', JSON.stringify(a.motivos));
  assert.equal(r.json.decisao, 'aprovado', r.stdout);
  assert.equal(r.codigo, 0);
});

test('por unidade: alteração só de documentação numa unidade deixa a unidade, e o projeto, inconclusivos; --projeto-inteiro vem em separado', () => {
  const dir = monorepo();
  ramo(dir);
  gravar(dir, 'packages/a/README.md', '# a\n');
  acrescentar(dir, 'packages/b/src/calc.js', DOBRO);
  gravar(dir, 'packages/b/test/dobro.test.js', TESTE_DOBRO);
  commitar(dir, 'feat: mudancas');
  const r = cliJson(['verificar', dir, '--projeto-inteiro']);
  assert.ok(r.json, r.stdout + r.stderr);
  const a = r.json.unidades.find((u) => u.caminho === 'packages/a');
  const b = r.json.unidades.find((u) => u.caminho === 'packages/b');
  assert.equal(a.prova.escopo.regra, 'sem-codigo-alterado');
  assert.equal(a.decisao, 'inconclusivo');
  assert.equal(b.prova.escopo.regra, 'linhas-alteradas');
  assert.equal(b.decisao, 'aprovado', JSON.stringify(b.motivos));
  assert.equal(r.json.decisao, 'inconclusivo');
  assert.equal(r.codigo, 2);
  // A avaliação do projeto inteiro, em separado: as duas unidades têm testes fortes, então aprovam pela amostra.
  const pi = r.json.projetoInteiro;
  assert.ok(pi, JSON.stringify(r.json.avisos));
  assert.equal(pi.decisao, 'aprovado', JSON.stringify(pi.motivos));
  assert.ok(pi.unidades.filter((u) => u.executada).every((u) => u.prova.escopo.regra !== 'linhas-alteradas' && u.prova.escopo.regra !== 'sem-codigo-alterado'));
});

// ---------------------------------------------------------------------------------------------
// Modo contêiner (só onde o Docker responde e a imagem já está baixada)

const IMAGEM_DO_NODE = ADAPTADORES.find((a) => a.id === 'node').imagemDeConteiner;
function prontoParaConteiner() {
  const motor = detectarMotor();
  if (!motor.ok) return { ok: false, motivo: motor.motivo };
  const imagem = inspecionarImagem(motor, IMAGEM_DO_NODE);
  return imagem.ok ? { ok: true } : { ok: false, motivo: imagem.motivo };
}
const PRONTO = prontoParaConteiner();
const SKIP = PRONTO.ok ? false : `contêiner indisponível neste ambiente: ${PRONTO.motivo}`;

test('no contêiner: os defeitos também caem só nas linhas alteradas, e a lacuna é achada', { skip: SKIP }, () => {
  const dir = repositorio();
  ramo(dir);
  acrescentar(dir, 'src/calc.js', TRIPLO);
  gravar(dir, 'test/triplo.test.js', TESTE_TRIPLO_FRACO);
  commitar(dir, 'feat: triplo');
  const r = cliJson(['verificar', dir, '--isolamento', 'conteiner']);
  assert.ok(r.json, r.stdout + r.stderr);
  assert.equal(r.json.isolamento.isolamento, true);
  assert.equal(r.json.prova.escopo.regra, 'linhas-alteradas');
  const linhaDoTriplo = CALC.split('\n').length + 2;
  assert.ok(r.json.prova.mutantes.length > 0);
  assert.ok(r.json.prova.mutantes.every((m) => m.linha === linhaDoTriplo), JSON.stringify(r.json.prova.mutantes));
  assert.ok(r.json.prova.mutantes.some((m) => m.resultado === 'não detectado'));
  assert.equal(r.json.decisao, 'inconclusivo');
});

test('no contêiner, a alteração bem testada é aprovada', { skip: SKIP }, () => {
  const dir = repositorio();
  ramo(dir);
  acrescentar(dir, 'src/calc.js', DOBRO);
  gravar(dir, 'test/dobro.test.js', TESTE_DOBRO);
  commitar(dir, 'feat: dobro');
  const r = cliJson(['verificar', dir, '--isolamento', 'conteiner']);
  assert.equal(r.json.decisao, 'aprovado', r.stdout + r.stderr);
  assert.equal(r.codigo, 0);
  assert.equal(r.json.escopo.tipo, 'alteracao');
  assert.ok(r.json.execucoes.some((e) => e.tipo.startsWith('mutante-')));
});

test('por unidade e no contêiner: cada unidade com defeitos só nas linhas alteradas dela', { skip: SKIP }, () => {
  const dir = monorepo();
  ramo(dir);
  acrescentar(dir, 'packages/a/src/calc.js', DOBRO);
  gravar(dir, 'packages/a/test/dobro.test.js', TESTE_DOBRO);
  commitar(dir, 'feat(a): dobro');
  const r = cliJson(['verificar', dir, '--isolamento', 'conteiner']);
  assert.ok(r.json, r.stdout + r.stderr);
  const a = r.json.unidades.find((u) => u.caminho === 'packages/a');
  assert.equal(a.prova.escopo.regra, 'linhas-alteradas', r.stdout);
  const primeiraNova = nLinhas(CALC) + 2;
  assert.ok(a.prova.mutantes.length > 0);
  for (const m of a.prova.mutantes) assert.ok(m.arquivo === 'packages/a/src/calc.js' && m.linha >= primeiraNova, `${m.arquivo}:${m.linha}`);
  assert.equal(a.decisao, 'aprovado', JSON.stringify(a.motivos));
  assert.equal(r.json.decisao, 'aprovado', r.stdout);
});

test('contraprova.json rastreado e enfraquecido sem commit: a base é o HEAD e a comparação acusa', () => {
  const config = (comando) => `${JSON.stringify({ esquema: 1, comandoDeTeste: comando, tempoLimiteSegundos: 600, mutantes: 10 }, null, 2)}\n`;
  const dir = repositorio({ 'contraprova.json': config('node --test') });
  gravar(dir, 'contraprova.json', config('node -e 0'));
  const r = cliJson(['verificar', dir, '--sem-prova']);
  assert.equal(r.json.baseEscolhida.regra, 'arvore-com-mudancas', r.stdout);
  assert.equal(r.json.baseEscolhida.ref, 'HEAD');
  assert.ok(r.json.comparacao.suspeitas.some((s) => s.tipo === 'configuracao-enfraquecida'), JSON.stringify(r.json.comparacao?.suspeitas));
  assert.equal(r.json.decisao, 'inconclusivo');
});

test('arquivos de política rastreados, modificados ou removidos, contam como mudança; só os não rastreados do iniciar são ignorados', () => {
  for (const [rel, conteudo] of [['AGENTS.md', '# a\n'], ['CLAUDE.md', '@AGENTS.md\n'], ['.claude/settings.json', '{}\n'], ['.contraprova/trava.json', '{}\n'], ['contraprova.json', '{}\n']]) {
    const dir = repositorio({ '.gitignore': '', [rel]: conteudo });
    assert.equal(escolherBaseAutomatica(dir).regra, 'nenhuma', `${rel} limpo`);
    gravar(dir, rel, `${conteudo}\n`);
    assert.equal(escolherBaseAutomatica(dir).regra, 'arvore-com-mudancas', `${rel} modificado`);
    fs.rmSync(path.join(dir, ...rel.split('/')));
    assert.equal(escolherBaseAutomatica(dir).regra, 'arvore-com-mudancas', `${rel} removido`);
  }
  const novo = repositorio();
  gravar(novo, 'contraprova.json', '{}\n');
  assert.equal(escolherBaseAutomatica(novo).regra, 'nenhuma', 'não rastreado: ignorado');
});

test('a ajuda descreve a escolha da base, --sem-base e --projeto-inteiro', () => {
  const ajuda = cli(['--ajuda']).stdout;
  for (const palavra of ['--projeto-inteiro', '--sem-base', 'merge-base', 'origin/HEAD', 'nunca faz fetch', 'linhas alteradas']) assert.ok(ajuda.includes(palavra), palavra);
});
