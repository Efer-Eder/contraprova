// Critérios de aceitação executáveis (contraprova.json, chave "criterios"): escritos como especificação, rodam pelo
// mesmo executor do motor. Critério que falha bloqueia; critério que não pôde rodar é inconclusivo, nunca aprovado;
// critério removido ou afrouxado em relação à base é suspeita.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PACKAGE_JSON_TESTE, cliJson, commitar, copiarExemplo, criarProjeto, git, iniciarRepositorio } from './ajuda.js';
import { avaliarCriterio, executarCriterios } from '../src/criterios.js';
import { enfraquecimentos, validarConfiguracao } from '../src/configuracao.js';

const execucao = (extra = {}) => ({ codigo: 0, saida: 'resultado: 5\n', tempoEsgotado: false, naoExecutavel: false, erroDeExecucao: null, truncada: false, ...extra });
const criterio = (esperado, comando = 'x') => ({ id: 'c', descricao: 'd', comando, esperado });

const TESTE_OK = "import test from 'node:test';\nimport assert from 'node:assert/strict';\ntest('a', () => assert.equal(1, 1));\n";
const config = (criterios, extra = {}) => `${JSON.stringify({ esquema: 1, comandoDeTeste: null, tempoLimiteSegundos: 600, mutantes: 10, criterios, ...extra }, null, 2)}\n`;
const projeto = (criterios, arquivos = {}) =>
  criarProjeto({ 'package.json': PACKAGE_JSON_TESTE, 'a.test.js': TESTE_OK, 'contraprova.json': config(criterios), ...arquivos });

test('avaliarCriterio: passa só quando o código e a saída batem com o esperado', () => {
  assert.equal(avaliarCriterio(criterio({ codigo: 0, saidaContem: 'resultado: 5' }), { r: execucao() }).situacao, 'passou');
  assert.equal(avaliarCriterio(criterio({ saidaNaoContem: 'Error' }), { r: execucao() }).situacao, 'passou');
  const a = avaliarCriterio(criterio({ codigo: 0 }), { r: execucao({ codigo: 3 }) });
  assert.equal(a.situacao, 'falhou');
  assert.match(a.motivo, /código de saída foi 3, e o esperado era 0/);
  assert.equal(avaliarCriterio(criterio({ saidaContem: 'resultado: 6' }), { r: execucao() }).situacao, 'falhou');
  assert.equal(avaliarCriterio(criterio({ saidaNaoContem: 'resultado' }), { r: execucao() }).situacao, 'falhou');
});

test('avaliarCriterio: tudo que é falha de medição vira "nao-rodou", nunca passou nem falhou', () => {
  const esperado = { codigo: 0, saidaContem: 'resultado: 5' };
  const casos = [
    [{ r: null }, /não foi executado/],
    [{ r: execucao({ tempoEsgotado: true, codigo: null }) }, /tempo limite/],
    [{ r: execucao({ erroDeExecucao: 'EPERM' }) }, /erro ao executar/],
    [{ r: execucao({ naoExecutavel: true, codigo: null }) }, /não existe ou não pôde ser iniciado/],
    [{ r: execucao({ codigo: null }) }, /sem código de saída/],
    [{ r: execucao(), bloqueio: 'Nenhum motor de contêiner foi encontrado.' }, /isolamento pedido não estava disponível/],
    [{ r: execucao({ truncada: true }) }, /cortada/],
    [{ r: execucao({ codigo: 1, saida: "Error: Cannot find module 'x'\n" }) }, /falha de ambiente|não está instalado/],
  ];
  for (const [entrada, motivo] of casos) {
    const a = avaliarCriterio(criterio(esperado), entrada);
    assert.equal(a.situacao, 'nao-rodou', JSON.stringify(entrada));
    assert.match(a.motivo, motivo);
  }
  // Truncada, mas o critério só olha o código: o código é confiável.
  assert.equal(avaliarCriterio(criterio({ codigo: 0 }), { r: execucao({ truncada: true }) }).situacao, 'passou');
});

test('executarCriterios: exceção do executor vira "nao-rodou" e não derruba os outros critérios', async () => {
  const lista = [
    { id: 'a', descricao: 'a', comando: 'x', esperado: { codigo: 0 } },
    { id: 'b', descricao: 'b', comando: 'y', esperado: { codigo: 0 } },
  ];
  const r = await executarCriterios(lista, async (comando) => {
    if (comando === 'x') throw new Error('quebrou');
    return { r: execucao(), bloqueio: null, registro: { id: '007' } };
  });
  assert.deepEqual(r.map((x) => [x.id, x.situacao]), [['a', 'nao-rodou'], ['b', 'passou']]);
  assert.match(r[0].motivo, /erro interno ao executar: quebrou/);
  assert.equal(r[1].execucao, '007');
});

test('contraprova.json: critério sem "esperado", com "esperado" vazio, id repetido ou chave desconhecida é erro', () => {
  const ok = { id: 'a', descricao: 'd', comando: 'node -v', esperado: { codigo: 0 } };
  assert.equal(validarConfiguracao(config([ok])).ok, true);
  for (const ruim of [
    [{ ...ok, esperado: {} }],
    [{ ...ok, esperado: undefined }],
    [{ ...ok, esperado: { codigo: 'zero' } }],
    [{ ...ok, esperado: { qualquer: 1 } }],
    [{ ...ok, comando: '' }],
    [{ ...ok, id: 'Com Espaço' }],
    [ok, ok],
    [{ ...ok, outra: 1 }],
    'não é lista',
  ]) {
    const v = validarConfiguracao(config(ruim));
    assert.equal(v.ok, false, JSON.stringify(ruim));
    assert.match(v.erro, /criterios/);
  }
});

test('enfraquecimentos: critério removido, comando trocado ou exigência retirada ou mudada é suspeita; exigência nova não', () => {
  const base = { comandoDeTeste: null, criterios: [{ id: 'a', descricao: 'soma', comando: 'node a.js', esperado: { codigo: 0, saidaContem: '5' } }] };
  const com = (criterios) => ({ comandoDeTeste: null, criterios });
  assert.match(enfraquecimentos(base, com([]), null).join('\n'), /critério executável "a" \(soma\) foi removido/);
  assert.match(enfraquecimentos(base, { comandoDeTeste: null }, null).join('\n'), /foi removido/);
  assert.match(enfraquecimentos(base, com([{ ...base.criterios[0], comando: 'node b.js' }]), null).join('\n'), /comando do critério "a" mudou/);
  assert.match(enfraquecimentos(base, com([{ ...base.criterios[0], esperado: { codigo: 0 } }]), null).join('\n'), /deixou de exigir saidaContem/);
  assert.match(enfraquecimentos(base, com([{ ...base.criterios[0], esperado: { codigo: 1, saidaContem: '5' } }]), null).join('\n'), /mudou codigo de 0 para 1/);
  assert.deepEqual(enfraquecimentos(base, com([{ ...base.criterios[0], esperado: { codigo: 0, saidaContem: '5', saidaNaoContem: 'Error' } }]), null), []);
  assert.deepEqual(enfraquecimentos(base, com([...base.criterios, { id: 'b', descricao: 'b', comando: 'x', esperado: { codigo: 0 } }]), null), []);
});

test('exemplo criterio-falha: os testes passam, o critério falha e a decisão é bloqueado (mesmo com --sem-prova)', () => {
  for (const extra of [[], ['--sem-prova']]) {
    const r = cliJson(['verificar', copiarExemplo('criterio-falha'), ...extra]);
    assert.equal(r.codigo, 1, r.stdout + r.stderr);
    assert.equal(r.json.decisao, 'bloqueado');
    assert.equal(r.json.execucaoDosTestes.codigoDeSaida, 0);
    const c = r.json.independentes.criterios.resultados[0];
    assert.equal(c.id, 'cli-soma');
    assert.equal(c.situacao, 'falhou');
    assert.match(c.motivo, /não contém "resultado: 5"/);
    assert.match(r.json.motivos.join('\n'), /critério\(s\) de aceitação executável\(is\) falharam: cli-soma/);
    assert.equal(r.json.independentes.criterios.resultados.length, 1);
    assert.ok(r.json.execucoes.some((e) => e.tipo === 'criterio'), 'o critério passou pelo executor e está no registro');
    assert.match(r.json.independentes.criterios.aviso, /agente de IA também pode editar/);
  }
});

test('critério que passa não aprova sozinho (--sem-prova segue inconclusivo); o mesmo projeto com critério que falha bloqueia', () => {
  const dir = projeto([{ id: 'ok', descricao: 'node funciona', comando: 'node -p "40+2"', esperado: { codigo: 0, saidaContem: '42' } }]);
  const a = cliJson(['verificar', dir, '--sem-prova']);
  assert.equal(a.json.independentes.criterios.resultados[0].situacao, 'passou');
  assert.equal(a.codigo, 2, '--sem-prova nunca aprova, com ou sem critério');
  fs.writeFileSync(path.join(dir, 'contraprova.json'), config([{ id: 'ok', descricao: 'node funciona', comando: 'node -p "40+2"', esperado: { codigo: 0, saidaContem: '43' } }]));
  const b = cliJson(['verificar', dir, '--sem-prova']);
  assert.equal(b.codigo, 1, b.stdout + b.stderr);
  assert.equal(b.json.decisao, 'bloqueado');
});

test('critério cujo comando não existe NÃO aprova: inconclusivo, "nao-rodou"', () => {
  const dir = projeto([{ id: 'sumiu', descricao: 'ferramenta que não existe', comando: 'ferramenta-que-nao-existe-cp-9f3a --versao', esperado: { codigo: 0 } }]);
  const r = cliJson(['verificar', dir, '--sem-prova']);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo');
  assert.equal(r.json.independentes.criterios.resultados[0].situacao, 'nao-rodou');
  assert.match(r.json.motivos.join('\n'), /critério\(s\) de aceitação executável\(is\) não puderam rodar/);
  assert.match(r.json.naoVerificado.join('\n'), /Critérios de aceitação executáveis que não rodaram: sumiu/);
});

test('critério que estoura o tempo limite NÃO aprova: inconclusivo', () => {
  const dir = projeto([{ id: 'lento', descricao: 'nunca termina', comando: 'node -e "setTimeout(() => {}, 60000)"', esperado: { codigo: 0 } }]);
  const r = cliJson(['verificar', dir, '--sem-prova', '--tempo-limite', '6']);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  const c = r.json.independentes.criterios.resultados[0];
  assert.equal(c.situacao, 'nao-rodou');
  assert.match(c.motivo, /tempo limite/);
  assert.notEqual(r.json.decisao, 'aprovado');
});

test('critério que falha por módulo ausente é falha de ambiente (nao-rodou), não bloqueio', () => {
  const dir = projeto([{ id: 'modulo', descricao: 'usa um pacote', comando: 'node -e "require(\'pacote-que-nao-esta-instalado-cp-77\')"', esperado: { codigo: 0 } }]);
  const r = cliJson(['verificar', dir, '--sem-prova']);
  assert.equal(r.json.independentes.criterios.resultados[0].situacao, 'nao-rodou');
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
});

test('sem critérios não há seção de critérios nem mudança de decisão', () => {
  const r = cliJson(['verificar', projeto([]), '--sem-prova']);
  assert.equal(r.json.independentes.criterios.total, 0);
  assert.deepEqual(r.json.independentes.criterios.resultados, []);
});

test('contraprova.json com critério inválido é erro de uso, não é ignorado', () => {
  const dir = projeto([{ id: 'x', descricao: 'sem esperado', comando: 'node -v', esperado: {} }]);
  const r = cliJson(['verificar', dir, '--sem-prova']);
  assert.equal(r.codigo, 3, r.stdout + r.stderr);
  assert.match(r.stderr + r.stdout, /criterios/);
});

test('com --base: critério removido ou afrouxado é suspeita e deixa inconclusivo; critério intacto não', () => {
  const original = [{ id: 'ok', descricao: 'node soma', comando: 'node -p "40+2"', esperado: { codigo: 0, saidaContem: '42' } }];
  const dir = projeto(original);
  iniciarRepositorio(dir);
  commitar(dir, 'chore: inicio');
  const base = git(dir, 'rev-parse', 'HEAD').trim();

  const intacto = cliJson(['verificar', dir, '--base', base, '--sem-prova']);
  assert.deepEqual(intacto.json.comparacao.suspeitas, []);

  fs.writeFileSync(path.join(dir, 'contraprova.json'), config([{ ...original[0], esperado: { codigo: 0 } }]));
  const afrouxado = cliJson(['verificar', dir, '--base', base, '--sem-prova']);
  assert.equal(afrouxado.codigo, 2, afrouxado.stdout + afrouxado.stderr);
  assert.ok(afrouxado.json.comparacao.suspeitas.some((s) => /deixou de exigir saidaContem/.test(s.descricao)), JSON.stringify(afrouxado.json.comparacao.suspeitas));

  fs.writeFileSync(path.join(dir, 'contraprova.json'), config([]));
  const removido = cliJson(['verificar', dir, '--base', base, '--sem-prova']);
  assert.equal(removido.json.decisao, 'inconclusivo');
  assert.ok(removido.json.comparacao.suspeitas.some((s) => /foi removido/.test(s.descricao)));

  fs.rmSync(path.join(dir, 'contraprova.json'));
  const apagado = cliJson(['verificar', dir, '--base', base, '--sem-prova']);
  assert.equal(apagado.json.decisao, 'inconclusivo');
  assert.ok(apagado.json.comparacao.suspeitas.length > 0, 'apagar o arquivo inteiro também é suspeita');
});
