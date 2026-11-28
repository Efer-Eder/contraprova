import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { main } from '../src/cli.js';
import { decidir } from '../src/decidir.js';
import { EXEMPLOS, cli, pastaTemporaria } from './ajuda.js';

function capturar() {
  const saida = { out: '', err: '' };
  const io = {
    stdout: { write: (t) => (saida.out += t), isTTY: false },
    stderr: { write: (t) => (saida.err += t), isTTY: false },
  };
  return { saida, io };
}

const correto = path.join(EXEMPLOS, 'correto');

// Uma prova que rodou direito: sentinela e base final passaram, critério padrão, escopo do projeto inteiro.
const provaBoa = (mutantes) => ({
  executada: true,
  mutantes,
  sentinela: { passou: true },
  baseFinal: { passou: true },
  orcamento: { reduzido: false, utilizados: mutantes.length, candidatos: mutantes.length, padrao: 10 },
  escopo: { regra: 'projeto-inteiro' },
});

test('erro interno na investigação vira inconclusivo (código 2), nunca aprovado', async () => {
  const { saida, io } = capturar();
  const codigo = await main(['verificar', correto, '--saida', pastaTemporaria()], io, {
    investigar: () => {
      throw new Error('falha simulada');
    },
  });
  assert.equal(codigo, 2);
  assert.match(saida.out, /Decisão: INCONCLUSIVO/);
  assert.doesNotMatch(saida.out, /APROVADO/);
  assert.match(saida.err, /falha simulada/);
  assert.match(saida.out, /consultivo local/);
});

test('erro interno na prova, depois de os testes passarem, vira inconclusivo', async () => {
  const { saida, io } = capturar();
  const codigo = await main(['verificar', correto, '--saida', pastaTemporaria()], io, {
    provar: async () => {
      throw new Error('falha simulada na prova');
    },
  });
  assert.equal(codigo, 2);
  assert.doesNotMatch(saida.out, /APROVADO/);
});

test('erro interno com --json imprime JSON com decisão inconclusivo', async () => {
  const { saida, io } = capturar();
  const codigo = await main(['verificar', correto, '--json', '--saida', pastaTemporaria()], io, {
    auditarEsteira: () => {
      throw new Error('falha simulada');
    },
  });
  assert.equal(codigo, 2);
  assert.equal(JSON.parse(saida.out).decisao, 'inconclusivo');
});

test('não conseguir gravar o relatório também é inconclusivo', () => {
  const arquivoNoLugarDeDiretorio = path.join(EXEMPLOS, 'correto', 'package.json');
  const r = cli(['verificar', correto, '--sem-prova', '--saida', arquivoNoLugarDeDiretorio]);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.match(r.stdout, /INCONCLUSIVO/);
});

test('decidir: entradas incompletas ou estranhas nunca resultam em aprovado', () => {
  const investigacao = { ecossistemas: ['node'], totais: { arquivosDeTeste: 1, testesIgnorados: 0 } };
  const ok = { codigo: 0, tempoEsgotado: false, naoExecutavel: false, erroDeExecucao: null, testesExecutados: 3 };
  const base = { investigacao, execucao: ok, comandoUsado: 'npm test', provaDesligada: false };

  // passou, mas a prova nem foi tentada
  assert.equal(decidir({ ...base, prova: undefined }).decisao, 'inconclusivo');
  // a prova existe, mas não executou
  assert.equal(decidir({ ...base, prova: { executada: false, motivoInconclusivo: 'x', mutantes: [] } }).decisao, 'inconclusivo');
  // a prova executou e nada foi detectado
  const ruim = { executada: true, mutantes: [{ resultado: 'não detectado' }] };
  assert.equal(decidir({ ...base, prova: ruim }).decisao, 'inconclusivo');
  // a prova executou com zero mutantes
  assert.equal(decidir({ ...base, prova: { executada: true, mutantes: [] } }).decisao, 'inconclusivo');
  // só erros de mutante
  assert.equal(decidir({ ...base, prova: { executada: true, mutantes: [{ resultado: 'erro' }] } }).decisao, 'inconclusivo');
  // o caso bom, para garantir que a função consegue aprovar (agora também com sentinela e base final aprovadas)
  assert.equal(decidir({ ...base, prova: provaBoa([{ resultado: 'detectado' }]) }).decisao, 'aprovado');
  // sem sentinela aprovada ou sem a base final, nunca aprova
  assert.equal(decidir({ ...base, prova: { executada: true, mutantes: [{ resultado: 'detectado' }] } }).decisao, 'inconclusivo');
  assert.equal(decidir({ ...base, prova: { ...provaBoa([{ resultado: 'detectado' }]), sentinela: { passou: false } } }).decisao, 'inconclusivo');
  assert.equal(decidir({ ...base, prova: { ...provaBoa([{ resultado: 'detectado' }]), baseFinal: { passou: false }, invalidaPor: 'x' } }).decisao, 'inconclusivo');
  // só defeitos inválidos: não há o que medir
  assert.equal(decidir({ ...base, prova: provaBoa([{ resultado: 'inválido' }, { resultado: 'inválido' }]) }).decisao, 'inconclusivo');
  // um sobrevivente ou um tempo esgotado impede a aprovação, mesmo com defeitos detectados
  assert.equal(decidir({ ...base, prova: provaBoa([{ resultado: 'detectado' }, { resultado: 'não detectado' }]) }).decisao, 'inconclusivo');
  assert.equal(decidir({ ...base, prova: provaBoa([{ resultado: 'detectado' }, { resultado: 'tempo esgotado' }]) }).decisao, 'inconclusivo');
  // defeitos inválidos ao lado de defeitos detectados não atrapalham
  assert.equal(decidir({ ...base, prova: provaBoa([{ resultado: 'detectado' }, { resultado: 'inválido' }]) }).decisao, 'aprovado');
  // orçamento reduzido nunca aprova
  assert.equal(
    decidir({ ...base, prova: { ...provaBoa([{ resultado: 'detectado' }]), orcamento: { reduzido: true, utilizados: 2, candidatos: 6, padrao: 10 } } }).decisao,
    'inconclusivo',
  );
  // falha de ambiente na execução principal é inconclusivo, não bloqueado
  assert.equal(decidir({ ...base, execucao: { ...ok, codigo: 1, falhaDeAmbiente: 'Cannot find package x' } }).decisao, 'inconclusivo');
  // a decisão aprovada traz a frase de que aprovado não é garantia
  assert.ok(decidir({ ...base, prova: provaBoa([{ resultado: 'detectado' }]) }).motivos.some((m) => /Não é garantia de ausência de bugs/.test(m)));
  // zero testes executados
  assert.equal(
    decidir({ ...base, execucao: { ...ok, testesExecutados: 0 }, provaDesligada: true }).decisao,
    'inconclusivo',
  );
  // sem execução alguma
  assert.equal(decidir({ ...base, execucao: null, comandoUsado: null }).decisao, 'inconclusivo');
  // tempo esgotado
  assert.equal(decidir({ ...base, execucao: { ...ok, codigo: null, tempoEsgotado: true }, provaDesligada: true }).decisao, 'inconclusivo');
  // falha dos testes vence qualquer outra coisa
  assert.equal(decidir({ ...base, execucao: { ...ok, codigo: 1 } }).decisao, 'bloqueado');
  // suspeita na comparação
  const comparacao = { ok: true, suspeitas: [{ tipo: 'x' }] };
  const prova = provaBoa([{ resultado: 'detectado' }]);
  assert.equal(decidir({ ...base, prova, comparacao: { ok: true, suspeitas: [] }, base: 'main' }).decisao, 'aprovado');
  assert.equal(decidir({ ...base, prova, comparacao, base: 'main' }).decisao, 'inconclusivo');
  // comparação pedida e que falhou
  assert.equal(decidir({ ...base, prova, comparacao: { ok: false, erro: 'x' }, base: 'main' }).decisao, 'inconclusivo');
});

test('tempo esgotado em mutante NÃO conta como detectado: é registrado à parte e impede a aprovação', () => {
  const investigacao = { ecossistemas: ['node'], totais: { arquivosDeTeste: 1, testesIgnorados: 0 } };
  const ok = { codigo: 0, tempoEsgotado: false, naoExecutavel: false, erroDeExecucao: null, testesExecutados: 3 };
  const r = decidir({
    investigacao,
    execucao: ok,
    comandoUsado: 'npm test',
    provaDesligada: false,
    prova: provaBoa([{ resultado: 'tempo esgotado' }, { resultado: 'não detectado' }]),
  });
  assert.equal(r.decisao, 'inconclusivo');
  assert.ok(r.motivos.some((m) => /terminaram por tempo esgotado: possível defeito detectado por travamento, não comprovado/.test(m)));
  assert.ok(r.motivos.some((m) => /sobreviveram/.test(m)));
});
