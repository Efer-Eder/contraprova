// Verificações independentes dentro da decisão: o que cada resultado faz com "aprovado", "bloqueado" e "inconclusivo".
// A regra que vale para todos: falha de medição (critério que não rodou, gerador que não devolveu nada) nunca aprova.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PACKAGE_JSON_TESTE, cliJson, commitar, copiarExemplo, criarProjeto, git, iniciarRepositorio, pythonExiste } from './ajuda.js';
import { decidir } from '../src/decidir.js';

const PROVA_BOA = {
  executada: true,
  mutantes: [{ resultado: 'detectado', arquivo: 'src/a.js' }],
  sentinela: { passou: true },
  baseFinal: { passou: true },
  orcamento: { reduzido: false, utilizados: 1, candidatos: 1, padrao: 10 },
  escopo: { regra: 'pastas-de-codigo-fonte', observacao: null },
};

function decidirCom(independentes) {
  return decidir({
    investigacao: { totais: { arquivosDeTeste: 1, testesIgnorados: 0 }, ecossistemas: ['node'], reconhecidosPeloNome: [] },
    ecossistemas: null,
    execucao: { codigo: 0, testesExecutados: 1 },
    comandoUsado: 'npm test',
    provaDesligada: false,
    prova: PROVA_BOA,
    comparacao: { ok: true, suspeitas: [] },
    base: 'HEAD',
    origemDoOrcamento: 'padrão do motor',
    independentes,
  });
}

const vazio = () => ({ achados: [], suspeitas: 0, observacoes: 0, criterios: { total: 0, resultados: [] }, gerador: null });
const criterio = (situacao, id = 'c') => ({ id, situacao, motivo: situacao === 'nao-rodou' ? 'o tempo limite estourou' : 'motivo' });
const achado = (nivel, tipo = 't') => ({ nivel, tipo, arquivo: 'a.js', linha: 1, descricao: 'd', evidencia: [] });
const gerador = (situacao, extra = {}) => ({ situacao, motivo: 'motivo', arquivos: ['a.test.js'], ...extra });

test('linha de base: sem achados nem critérios, a decisão continua aprovada', () => {
  assert.equal(decidirCom(null).decisao, 'aprovado');
  assert.equal(decidirCom(vazio()).decisao, 'aprovado');
});

test('critério que passa não muda a decisão; critério que falha bloqueia; critério que não rodou deixa inconclusivo (nunca aprovado)', () => {
  const com = (...resultados) => ({ ...vazio(), criterios: { total: resultados.length, resultados } });
  assert.equal(decidirCom(com(criterio('passou'))).decisao, 'aprovado');
  assert.equal(decidirCom(com(criterio('falhou'))).decisao, 'bloqueado');
  for (const situacao of ['nao-rodou', 'qualquer-outra-coisa']) {
    const r = decidirCom(com(criterio('passou', 'a'), criterio(situacao, 'b')));
    assert.equal(r.decisao, 'inconclusivo', situacao);
    assert.match(r.motivos.join('\n'), /não puderam rodar/);
  }
  assert.equal(decidirCom(com(criterio('falhou', 'a'), criterio('nao-rodou', 'b'))).decisao, 'bloqueado', 'um que falha bloqueia mesmo com outro sem rodar');
});

test('suspeita deixa inconclusivo; observação não muda nada', () => {
  assert.equal(decidirCom({ ...vazio(), achados: [achado('suspeita')], suspeitas: 1 }).decisao, 'inconclusivo');
  assert.equal(decidirCom({ ...vazio(), achados: [achado('observacao')], observacoes: 1 }).decisao, 'aprovado');
  assert.equal(decidirCom({ ...vazio(), achados: [achado('qualquer')], observacoes: 1 }).decisao, 'aprovado');
});

test('gerador: passou não ajuda, falhou e não-rodou deixam inconclusivo, e nenhuma situação bloqueia', () => {
  const com = (g) => decidirCom({ ...vazio(), gerador: g }).decisao;
  assert.equal(com(gerador('passou')), 'aprovado', 'o projeto já era aprovado: o gerador não mexe');
  for (const situacao of ['falhou', 'nao-rodou', 'sem-testes']) assert.equal(com(gerador(situacao)), 'inconclusivo', situacao);
  for (const situacao of ['passou', 'falhou', 'nao-rodou', 'sem-testes']) assert.notEqual(com(gerador(situacao)), 'bloqueado', situacao);
});

test('as verificações independentes nunca tiram um bloqueio nem aprovam um projeto que a decisão base deixou inconclusivo', () => {
  const baseInconclusiva = (independentes) =>
    decidir({
      investigacao: { totais: { arquivosDeTeste: 1, testesIgnorados: 0 }, ecossistemas: ['node'], reconhecidosPeloNome: [] },
      ecossistemas: null,
      execucao: { codigo: 0, testesExecutados: 1 },
      comandoUsado: 'npm test',
      provaDesligada: true,
      prova: null,
      comparacao: { ok: true, suspeitas: [] },
      base: 'HEAD',
      origemDoOrcamento: 'padrão do motor',
      independentes,
    });
  const ok = { ...vazio(), criterios: { total: 1, resultados: [criterio('passou')] }, gerador: gerador('passou') };
  assert.equal(baseInconclusiva(ok).decisao, 'inconclusivo');
  const falhou = decidirCom({ ...vazio(), criterios: { total: 1, resultados: [criterio('falhou')] }, gerador: gerador('passou') });
  assert.equal(falhou.decisao, 'bloqueado');
});

test('relatório: a decisão e a seção de verificações independentes aparece no relatório em Markdown', () => {
  const dir = copiarExemplo('criterio-falha');
  const r = cliJson(['verificar', dir, '--sem-base', '--sem-prova']);
  const md = fs.readFileSync(path.join(r.saida, 'relatorio.md'), 'utf8');
  assert.match(md, /## Verificações independentes/);
  assert.match(md, /cli-soma/);
  assert.match(md, /agente de IA também pode editar/);
});

test('com --base, só os arquivos alterados são conferidos (um problema antigo e não tocado não reaparece)', () => {
  const dir = criarProjeto({
    'package.json': PACKAGE_JSON_TESTE,
    'src/a.js': 'export const a = 1;\n',
    'src/velho.js': "import x from 'pacote-antigo-cp-31';\nexport default x;\n",
    'test/a.test.js': "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { a } from '../src/a.js';\ntest('a', () => assert.equal(a, 1));\n",
  });
  iniciarRepositorio(dir);
  commitar(dir, 'chore: inicio');
  const base = git(dir, 'rev-parse', 'HEAD').trim();
  fs.writeFileSync(path.join(dir, 'src', 'a.js'), 'export const a = 1;\nexport const b = 2;\n');
  const alterado = cliJson(['verificar', dir, '--base', base, '--sem-prova']);
  assert.deepEqual(alterado.json.independentes.achados.filter((x) => x.nivel === 'suspeita'), [], 'o import do arquivo não alterado não é conferido');
  assert.deepEqual(alterado.json.independentes.foco.arquivos, ['src/a.js']);
  const inteiro = cliJson(['verificar', dir, '--sem-base', '--sem-prova']);
  assert.ok(inteiro.json.independentes.achados.some((x) => x.tipo === 'dependencia-nao-declarada' && x.arquivo === 'src/velho.js'));
  // Se o package.json mudou, as dependências valem para o projeto inteiro.
  fs.writeFileSync(path.join(dir, 'package.json'), `${PACKAGE_JSON_TESTE.replace('"version": "0.0.0"', '"version": "0.0.1"')}\n`);
  const manifesto = cliJson(['verificar', dir, '--base', base, '--sem-prova']);
  assert.equal(manifesto.json.independentes.foco.dependenciasEmTodoOProjeto, true);
  assert.ok(manifesto.json.independentes.achados.some((x) => x.arquivo === 'src/velho.js'));
});

test('monorepo (por unidade): o defeito sobrevivente de uma unidade é cruzado com o sinal pelo caminho a partir da raiz', { skip: !pythonExiste() && 'sem Python neste ambiente' }, () => {
  const dir = copiarExemplo('monorepo-teste-fraco');
  const util = path.join(dir, 'servicos', 'util', 'util.py');
  fs.writeFileSync(util, `${fs.readFileSync(util, 'utf8')}\n\ndef taxa_mock(valor):\n    return valor\n`);
  const r = cliJson(['verificar', dir, '--sem-base']);
  assert.equal(r.json.decisao, 'inconclusivo', r.stdout + r.stderr);
  const a = r.json.independentes.achados.find((x) => x.tipo === 'implementacao-simulada-sem-prova');
  assert.ok(a, JSON.stringify(r.json.independentes.achados));
  assert.equal(a.arquivo, 'servicos/util/util.py');
  assert.ok(a.evidencia.some((l) => /defeito #\d+ em servicos\/util\/util\.py:\d+/.test(l) && /sobreviveu/.test(l)), a.evidencia.join(' | '));
  assert.equal(r.json.independentes.achados.filter((x) => x.arquivo?.startsWith('servicos/util/servicos/')).length, 0, 'o caminho não pode ficar com prefixo duplicado');
});

test('o monorepo aprovado e o correto não ganham achados das verificações independentes', { skip: !pythonExiste() && 'sem Python neste ambiente' }, () => {
  for (const nome of ['monorepo-aprovado', 'correto']) {
    const r = cliJson(['verificar', copiarExemplo(nome), '--sem-base']);
    assert.equal(r.codigo, 0, `${nome}: ${r.stdout}${r.stderr}`);
    assert.deepEqual(r.json.independentes.achados, [], nome);
  }
});
