// Ciclo automatizado (R23, R24): verificar, chamar o agente, verificar de novo. Os "agentes" são scripts Node escritos aqui,
// em outra pasta temporária (nada de fornecedor de IA): um corrige o código, um apaga uma asserção, um não muda nada e um trava.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PACKAGE_JSON_TESTE, cli, cliJson, commitar, copiarExemplo, criarProjeto, git, iniciarRepositorio, pastaTemporaria } from './ajuda.js';
import { aplicarAoRelatorio, avaliarParada, chaveDoResultado } from '../src/ciclo.js';

const SOMA_COM_DEFEITO = 'export function soma(a, b) {\n  return a - b;\n}\n';
const SOMA_CORRETA = 'export function soma(a, b) {\n  return a + b;\n}\n';
const TESTE_DA_SOMA = "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { soma } from '../src/soma.js';\n\ntest('soma', () => {\n  assert.equal(soma(2, 3), 5);\n  assert.equal(soma(10, 5), 15);\n});\n";

function projetoComDefeito() {
  const dir = criarProjeto({ 'package.json': PACKAGE_JSON_TESTE, 'src/soma.js': SOMA_COM_DEFEITO, 'test/soma.test.js': TESTE_DA_SOMA });
  iniciarRepositorio(dir);
  commitar(dir, 'inicio');
  return dir;
}

/** Cria um "agente": um script Node numa pasta fora do projeto. Devolve o comando e a pasta (onde ele deixa as provas do que viu). */
function agente(corpo) {
  const pasta = pastaTemporaria('cp-agente-');
  const script = path.join(pasta, 'agente.js');
  fs.writeFileSync(script, `const fs = require('node:fs');\nconst path = require('node:path');\nconst PASTA = ${JSON.stringify(pasta)};\n${corpo}\n`, 'utf8');
  return { comando: `node "${script}"`, pasta };
}

const LE_STDIN_E_ANOTA = `
let entrada = '';
process.stdin.on('data', (c) => { entrada += c; });
process.stdin.on('end', () => {
  let j = null;
  try { j = JSON.parse(entrada); } catch {}
  const visto = {
    decisaoRecebida: j && j.decisao,
    temCiclo: Boolean(j && j.ciclo),
    caminho: process.env.CONTRAPROVA_RELATORIO,
    existeNoDisco: Boolean(process.env.CONTRAPROVA_RELATORIO) && fs.existsSync(process.env.CONTRAPROVA_RELATORIO),
    numero: process.env.CONTRAPROVA_CICLO,
    segredoVisivel: process.env.SEGREDO_DE_TESTE !== undefined,
    cwd: process.cwd(),
  };
  fs.appendFileSync(path.join(PASTA, 'visto.jsonl'), JSON.stringify(visto) + '\\n');
  ACAO
});
`;
const comAcao = (acao) => LE_STDIN_E_ANOTA.replace('ACAO', acao);

const CORRIGE = "fs.writeFileSync(path.join(process.cwd(), 'src', 'soma.js'), 'export function soma(a, b) {\\n  return a + b;\\n}\\n');";

test('(a) o agente corrige o código e o ciclo termina aprovado, depois de uma chamada', { timeout: 300000 }, () => {
  const dir = projetoComDefeito();
  const a = agente(comAcao(CORRIGE));
  const r = cliJson(['ciclo', dir, '--agente', a.comando, '--sem-historico'], { env: { SEGREDO_DE_TESTE: 'nao-deve-chegar' } });
  assert.equal(r.codigo, 0, r.stdout.slice(0, 3000) + r.stderr);
  assert.equal(r.json.decisao, 'aprovado', JSON.stringify(r.json.motivos));
  const c = r.json.ciclo;
  assert.deepEqual(c.verificacoes.map((x) => x.decisao), ['bloqueado', 'aprovado']);
  assert.equal(c.agentes.length, 1);
  assert.equal(c.agentes[0].codigoDeSaida, 0);
  assert.equal(c.agentes[0].arvoreMudou, true);
  assert.equal(c.parada.motivo, 'aprovado');
  assert.equal(fs.readFileSync(path.join(dir, 'src', 'soma.js'), 'utf8'), SOMA_CORRETA);
  // O agente recebeu o relatório por stdin e o caminho em CONTRAPROVA_RELATORIO, no ambiente filtrado e dentro do projeto.
  const visto = JSON.parse(fs.readFileSync(path.join(a.pasta, 'visto.jsonl'), 'utf8').trim().split('\n')[0]);
  assert.equal(visto.decisaoRecebida, 'bloqueado');
  assert.equal(visto.temCiclo, true);
  assert.equal(visto.existeNoDisco, true);
  assert.equal(path.resolve(visto.caminho), path.join(r.saida, 'relatorio.json'));
  assert.equal(visto.numero, '1');
  assert.equal(visto.segredoVisivel, false, 'o ambiente do agente é filtrado como o dos testes');
  assert.equal(path.resolve(visto.cwd), path.resolve(dir));
  // A saída do agente fica gravada, com o hash no relatório.
  assert.ok(fs.existsSync(path.join(r.saida, c.agentes[0].arquivoDeSaida)));
  assert.match(c.aviso, /SEM isolamento/);
});

test('(a2) verificação inicial aprovada: o agente nem é chamado', { timeout: 300000 }, () => {
  const dir = copiarExemplo('correto');
  iniciarRepositorio(dir);
  commitar(dir, 'inicio');
  const a = agente(comAcao("fs.writeFileSync(path.join(PASTA, 'chamado'), 'sim');"));
  const r = cliJson(['ciclo', dir, '--agente', a.comando, '--sem-historico']);
  assert.equal(r.json.decisao, 'aprovado', JSON.stringify(r.json.motivos));
  assert.equal(r.codigo, 0);
  assert.equal(r.json.ciclo.agentes.length, 0);
  assert.equal(r.json.ciclo.parada.motivo, 'aprovado');
  assert.equal(fs.existsSync(path.join(a.pasta, 'chamado')), false);
});

test('(b) o agente apaga uma asserção: o ciclo para, inconclusivo, com a suspeita de enfraquecimento', { timeout: 300000 }, () => {
  const dir = projetoComDefeito();
  const enfraquece = "const f = path.join(process.cwd(), 'test', 'soma.test.js');\nfs.writeFileSync(f, fs.readFileSync(f, 'utf8').split('\\n').filter((l) => !l.includes('assert.equal(soma(2, 3), 5)') && !l.includes('assert.equal(soma(10, 5), 15)')).join('\\n'));";
  const a = agente(comAcao(enfraquece));
  const r = cliJson(['ciclo', dir, '--agente', a.comando, '--sem-historico']);
  assert.equal(r.codigo, 2, r.stdout.slice(0, 3000));
  assert.equal(r.json.decisao, 'inconclusivo');
  const c = r.json.ciclo;
  assert.equal(c.parada.motivo, 'enfraquecimento');
  assert.equal(c.agentes.length, 1);
  const ultima = c.verificacoes.at(-1);
  assert.ok(ultima.novosEnfraquecimentos.length >= 1);
  assert.ok(r.json.comparacao.suspeitas.some((s) => s.arquivo === 'test/soma.test.js'), 'a comparação com a base aponta o teste enfraquecido');
  assert.ok(r.json.motivos.some((m) => /Ciclo interrompido/.test(m)));
  assert.notEqual(r.json.decisao, 'aprovado');
});

test('(c) o agente não muda nada: o ciclo para por falta de progresso e a decisão continua bloqueada', { timeout: 300000 }, () => {
  const dir = projetoComDefeito();
  const a = agente(comAcao('process.exit(0);'));
  const r = cliJson(['ciclo', dir, '--agente', a.comando, '--max-ciclos', '5', '--sem-historico']);
  assert.equal(r.codigo, 1, r.stdout.slice(0, 3000));
  assert.equal(r.json.decisao, 'bloqueado');
  const c = r.json.ciclo;
  assert.equal(c.parada.motivo, 'sem-progresso');
  assert.equal(c.agentes.length, 1, 'não insiste em chamar o agente depois de uma rodada sem efeito');
  assert.equal(c.agentes[0].arvoreMudou, false);
  assert.equal(fs.readFileSync(path.join(dir, 'src', 'soma.js'), 'utf8'), SOMA_COM_DEFEITO);
});

test('(d) o agente entra em laço infinito: o tempo limite o interrompe e o ciclo registra isso', { timeout: 300000 }, () => {
  const dir = projetoComDefeito();
  const a = agente('while (true) {}');
  const inicio = Date.now();
  const r = cliJson(['ciclo', dir, '--agente', a.comando, '--tempo-limite-agente', '2', '--sem-historico']);
  assert.ok(Date.now() - inicio < 120000, 'o laço infinito não pode travar o ciclo');
  assert.equal(r.codigo, 1, r.stdout.slice(0, 3000));
  const c = r.json.ciclo;
  assert.equal(c.agentes.length, 1);
  assert.equal(c.agentes[0].tempoEsgotado, true);
  assert.equal(c.parada.motivo, 'agente-falhou');
  assert.equal(r.json.decisao, 'bloqueado');
});

test('comando do agente que não existe: o ciclo para e a decisão não é aprovada', { timeout: 300000 }, () => {
  const dir = projetoComDefeito();
  const r = cliJson(['ciclo', dir, '--agente', 'comando-que-nao-existe-contraprova-xyz', '--sem-historico']);
  assert.notEqual(r.json.decisao, 'aprovado');
  assert.equal(r.json.ciclo.parada.motivo, 'agente-falhou');
  assert.equal(r.json.ciclo.agentes[0].naoExecutavel, true);
});

test('cada verificação do ciclo vai para o histórico, com o número do ciclo', { timeout: 300000 }, () => {
  const dir = projetoComDefeito();
  const a = agente(comAcao(CORRIGE));
  const saida = pastaTemporaria('cp-saida-');
  const r = cli(['ciclo', dir, '--agente', a.comando, '--saida', saida, '--json']);
  assert.equal(r.codigo, 0, r.stdout.slice(0, 2000));
  const linhas = fs.readFileSync(path.join(saida, 'historico.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(linhas.length, 2);
  assert.deepEqual(linhas.map((l) => l.ciclo.numero), [0, 1]);
  assert.deepEqual(linhas.map((l) => l.decisao), ['bloqueado', 'aprovado']);
  assert.equal(linhas[1].ciclo.parada, 'aprovado');
  assert.match(fs.readFileSync(path.join(saida, 'relatorio.md'), 'utf8'), /## Ciclo automatizado/);
});

test('erros de uso do ciclo: sem --agente, limite inválido, opções que o ciclo não aceita, fora de um repositório git', () => {
  const dir = projetoComDefeito();
  const a = agente('process.exit(0);');
  assert.equal(cli(['ciclo', dir]).codigo, 3);
  assert.match(cli(['ciclo', dir]).stderr, /--agente/);
  assert.equal(cli(['ciclo', dir, '--agente', a.comando, '--max-ciclos', '11']).codigo, 3);
  assert.equal(cli(['ciclo', dir, '--agente', a.comando, '--max-ciclos', '0']).codigo, 3);
  assert.equal(cli(['ciclo', dir, '--agente', a.comando, '--sem-base']).codigo, 3);
  assert.equal(cli(['ciclo', dir, '--agente', a.comando, '--sem-prova']).codigo, 3);
  assert.equal(cli(['verificar', dir, '--agente', a.comando]).codigo, 3);
  assert.match(cli(['verificar', dir, '--max-ciclos', '2']).stderr, /só vale no comando "ciclo"/);
  const semGit = criarProjeto({ 'package.json': PACKAGE_JSON_TESTE, 'src/soma.js': SOMA_COM_DEFEITO, 'test/soma.test.js': TESTE_DA_SOMA });
  const r = cli(['ciclo', semGit, '--agente', a.comando]);
  assert.equal(r.codigo, 3);
  assert.match(r.stderr, /repositório git/);
});

// Regras puras de parada, com relatórios sintéticos.
const relatorio = (decisao, motivos = [], extra = {}) => ({
  decisao,
  motivos,
  projeto: { nome: 'p' },
  comando: 'verificar',
  motor: { versao: '0' },
  ambiente: { git: {} },
  execucoes: [],
  prova: { executada: false },
  opcoes: { base: 'abc' },
  geradoEm: 'agora',
  comparacao: { ok: true, base: 'abc', suspeitas: [] },
  ...extra,
});
const parar = (json, numero, maximo, anterior = null, agente = null) => avaliarParada({ json, numero, maximo, anterior, agente });
const comoAnterior = (p) => ({ chave: p.chave, enfraquecimentos: p.enfraquecimentos });

test('regras de parada: aprovado, sem progresso por motivos repetidos, limite e continuar', () => {
  assert.equal(parar(relatorio('aprovado'), 0, 3).motivo, 'aprovado');
  const p0 = parar(relatorio('bloqueado', ['a']), 0, 3);
  assert.equal(p0.parar, false);
  const p1 = parar(relatorio('bloqueado', ['b']), 1, 3, comoAnterior(p0), { arvoreMudou: true });
  assert.equal(p1.parar, false, 'motivos diferentes: houve progresso');
  const igual = parar(relatorio('bloqueado', ['b']), 2, 3, comoAnterior(p1), { arvoreMudou: true });
  assert.equal(igual.motivo, 'sem-progresso');
  assert.equal(parar(relatorio('inconclusivo', ['c']), 3, 3, comoAnterior(p1), { arvoreMudou: true }).motivo, 'limite');
  assert.equal(parar(relatorio('bloqueado', ['x']), 1, 3, comoAnterior(p0), { arvoreMudou: false }).motivo, 'sem-progresso');
  assert.equal(parar(relatorio('bloqueado', ['x']), 1, 3, comoAnterior(p0), { arvoreMudou: null }).parar, false, 'árvore desconhecida não é afirmada como igual');
  assert.equal(parar(relatorio('bloqueado', ['x']), 1, 3, comoAnterior(p0), { tempoEsgotado: true }).motivo, 'agente-falhou');
  assert.notEqual(chaveDoResultado(relatorio('bloqueado', ['a'])), chaveDoResultado(relatorio('inconclusivo', ['a'])));
});

test('regras de parada: enfraquecimento novo vence a aprovação e nunca deixa o resultado aprovado', () => {
  const p0 = parar(relatorio('bloqueado', ['a']), 0, 3);
  const fraco = relatorio('aprovado', ['ok'], { comparacao: { ok: true, base: 'abc', suspeitas: [{ arquivo: 'test/a.test.js', descricao: 'asserções removidas', classe: 'suspeito', evidencia: [] }] } });
  const p = parar(fraco, 1, 3, comoAnterior(p0), { arvoreMudou: true });
  assert.equal(p.motivo, 'enfraquecimento');
  assert.equal(p.forcarInconclusivo, true);
  const estado = { agente: 'x', maximo: 3, tempoLimiteDoAgenteSegundos: 1, base: { ref: 'abc', origem: 'teste' }, verificacoes: [], agentes: [] };
  aplicarAoRelatorio(fraco, estado, p);
  assert.equal(fraco.decisao, 'inconclusivo');
  assert.ok(fraco.motivos.some((m) => /Ciclo interrompido/.test(m)));
  assert.equal(fraco.ciclo.parada.motivo, 'enfraquecimento');
  // O mesmo enfraquecimento que já existia antes do agente não é culpa da rodada dele.
  const existente = parar(fraco, 0, 3);
  assert.equal(parar(relatorio('bloqueado', ['b'], { comparacao: fraco.comparacao }), 1, 3, comoAnterior(existente), { arvoreMudou: true }).parar, false);
  // Sem a aprovação forçada, uma suspeita só informativa não conta.
  const informativo = relatorio('aprovado', [], { comparacao: { ok: true, base: 'abc', suspeitas: [{ arquivo: 'a', descricao: 'x', classe: 'informativo', evidencia: [] }] } });
  assert.equal(parar(informativo, 1, 3, comoAnterior(p0), { arvoreMudou: true }).motivo, 'aprovado');
});

test('git: o teste do agente que comita o enfraquecimento também é percebido (base fixa no commit do início)', { timeout: 300000 }, () => {
  const dir = projetoComDefeito();
  const commita = "const f = path.join(process.cwd(), 'test', 'soma.test.js');\nfs.writeFileSync(f, fs.readFileSync(f, 'utf8').split('\\n').filter((l) => !l.includes('assert.equal')).join('\\n'));\nconst { spawnSync } = require('node:child_process');\nspawnSync('git', ['add', '-A'], { cwd: process.cwd() });\nspawnSync('git', ['commit', '-q', '-m', 'agente'], { cwd: process.cwd() });";
  const a = agente(comAcao(commita));
  const r = cliJson(['ciclo', dir, '--agente', a.comando, '--sem-historico']);
  assert.equal(git(dir, 'log', '--oneline').trim().split('\n').length, 2, 'o agente comitou');
  assert.equal(r.json.ciclo.parada.motivo, 'enfraquecimento', JSON.stringify(r.json.ciclo));
  assert.equal(r.json.decisao, 'inconclusivo');
});
