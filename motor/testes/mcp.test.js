// Servidor MCP por stdio: o teste troca mensagens JSON-RPC reais com o processo "contraprova mcp", uma por linha, como um cliente faria.
// Especificação seguida: MCP 2025-11-25 (lifecycle, transports/stdio e server/tools), lida em 2026-12-03.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { BIN, PACKAGE_JSON_TESTE, cli, criarProjeto } from './ajuda.js';
import { FERRAMENTAS, argumentosDoVerificar } from '../src/mcp.js';

const SOMA = 'export function soma(a, b) {\n  return a + b;\n}\n';
const TESTE = "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { soma } from '../src/soma.js';\ntest('soma', () => {\n  assert.equal(soma(2, 3), 5);\n});\n";

function projeto() {
  return criarProjeto({ 'package.json': PACKAGE_JSON_TESTE, 'src/soma.js': SOMA, 'test/soma.test.js': TESTE });
}

/** Um cliente MCP mínimo sobre o processo real. Qualquer linha de stdout que não seja JSON é guardada em "lixo". */
function iniciarServidor(dir) {
  const filho = spawn(process.execPath, [BIN, 'mcp', dir], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const recebidas = [];
  const lixo = [];
  const avisos = [];
  let stderr = '';
  let resto = '';
  filho.stdout.setEncoding('utf8');
  filho.stderr.setEncoding('utf8');
  filho.stderr.on('data', (c) => { stderr += c; });
  filho.stdout.on('data', (c) => {
    resto += c;
    for (let i = resto.indexOf('\n'); i !== -1; i = resto.indexOf('\n')) {
      const linha = resto.slice(0, i);
      resto = resto.slice(i + 1);
      if (linha.trim() === '') continue;
      try {
        recebidas.push(JSON.parse(linha));
      } catch {
        lixo.push(linha);
      }
      avisos.splice(0).forEach((f) => f());
    }
  });
  const saiu = new Promise((resolver) => filho.on('close', (codigo) => resolver(codigo)));
  const enviar = (msg) => filho.stdin.write(`${JSON.stringify(msg)}\n`);
  const enviarBruto = (texto) => filho.stdin.write(`${texto}\n`);
  const esperar = (id, ms = 200000) => new Promise((resolver, rejeitar) => {
    const limite = setTimeout(() => rejeitar(new Error(`sem resposta para o id ${id}; stderr: ${stderr}`)), ms);
    const olhar = () => {
      const m = recebidas.find((x) => x.id === id);
      if (m) {
        clearTimeout(limite);
        resolver(m);
      } else avisos.push(olhar);
    };
    olhar();
  });
  const chamar = async (id, method, params) => {
    enviar({ jsonrpc: '2.0', id, method, ...(params !== undefined ? { params } : {}) });
    return esperar(id);
  };
  const inicializar = async (versao = '2025-11-25') => {
    const r = await chamar(1, 'initialize', { protocolVersion: versao, capabilities: {}, clientInfo: { name: 'teste', version: '0' } });
    enviar({ jsonrpc: '2.0', method: 'notifications/initialized' });
    return r;
  };
  const fechar = async () => {
    filho.stdin.end();
    return saiu;
  };
  return { filho, recebidas, lixo, enviar, enviarBruto, esperar, chamar, inicializar, fechar, stderr: () => stderr };
}

/** Arquivos do projeto fora de .contraprova, com o conteúdo, para provar que o servidor não escreveu no projeto. */
function fotografia(dir) {
  const mapa = {};
  const visitar = (rel) => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.name === '.contraprova') continue;
      if (e.isDirectory()) visitar(r);
      else mapa[r] = fs.readFileSync(path.join(dir, r), 'utf8');
    }
  };
  visitar('');
  return mapa;
}

test('initialize: devolve a mesma versão quando é suportada, a mais nova quando não, e declara só "tools"', async () => {
  const s = iniciarServidor(projeto());
  try {
    const r = await s.inicializar('2025-06-18');
    assert.equal(r.jsonrpc, '2.0');
    assert.equal(r.result.protocolVersion, '2025-06-18');
    assert.deepEqual(Object.keys(r.result.capabilities), ['tools']);
    assert.equal(r.result.serverInfo.name, 'contraprova');
    assert.match(r.result.serverInfo.version, /^\d+\.\d+\.\d+/);
    assert.equal(typeof r.result.instructions, 'string');
    const desconhecida = await s.chamar(2, 'initialize', { protocolVersion: '1999-01-01', capabilities: {}, clientInfo: { name: 't', version: '0' } });
    assert.equal(desconhecida.result.protocolVersion, '2025-11-25');
    const sem = await s.chamar(3, 'initialize', { capabilities: {} });
    assert.equal(sem.error.code, -32602);
    assert.equal(s.recebidas.filter((m) => m.id === undefined).length, 0, 'a notificação "initialized" não recebe resposta');
    assert.equal(await s.fechar(), 0, 'sai com código 0 quando a entrada fecha');
    assert.deepEqual(s.lixo, [], 'nada além de mensagens JSON-RPC no stdout');
  } finally {
    s.filho.kill();
  }
});

test('antes do initialize só o ping responde; depois, tools/list traz as três ferramentas e nenhuma perigosa', async () => {
  const s = iniciarServidor(projeto());
  try {
    assert.deepEqual((await s.chamar(10, 'ping')).result, {});
    const antes = await s.chamar(11, 'tools/list');
    assert.equal(antes.error.code, -32600);
    await s.inicializar();
    const r = await s.chamar(12, 'tools/list');
    assert.deepEqual(r.result.tools.map((t) => t.name).sort(), ['investigar', 'relatorio', 'verificar']);
    for (const t of r.result.tools) {
      assert.equal(t.inputSchema.type, 'object');
      assert.equal(t.inputSchema.additionalProperties, false);
      assert.equal(typeof t.description, 'string');
      assert.match(t.name, /^[A-Za-z0-9_.-]{1,128}$/);
    }
    const proibidas = ['comando', 'gerador', 'agente', 'saida', 'diretorio', 'caminho', 'forcar', 'herdar_ambiente', 'sim', 'aceitar'];
    for (const t of FERRAMENTAS) for (const p of Object.keys(t.inputSchema.properties)) assert.ok(!proibidas.includes(p), `a ferramenta ${t.name} não pode aceitar "${p}"`);
    assert.ok(!r.result.tools.some((t) => /aceitar|iniciar|ciclo/.test(t.name)));
    assert.deepEqual(r.result.tools.find((t) => t.name === 'investigar').annotations.readOnlyHint, true);
    assert.deepEqual(r.result.tools.find((t) => t.name === 'relatorio').annotations.readOnlyHint, true);
  } finally {
    s.filho.kill();
  }
});

test('erros de protocolo: JSON inválido, lote, método e ferramenta desconhecidos, parâmetros inválidos', async () => {
  const s = iniciarServidor(projeto());
  try {
    await s.inicializar();
    s.enviarBruto('{isto nao é json');
    s.enviarBruto('[{"jsonrpc":"2.0","id":50,"method":"ping"}]');
    s.enviarBruto('{"jsonrpc":"1.0","id":51,"method":"ping"}');
    s.enviarBruto('');
    const inexistente = await s.chamar(52, 'recursos/ler');
    assert.equal(inexistente.error.code, -32601);
    const ferramenta = await s.chamar(53, 'tools/call', { name: 'aceitar', arguments: {} });
    assert.equal(ferramenta.error.code, -32602);
    assert.match(ferramenta.error.message, /desconhecida/);
    assert.equal((await s.chamar(54, 'tools/call', { arguments: {} })).error.code, -32602);
    assert.equal((await s.chamar(55, 'tools/call', { name: 'relatorio', arguments: [] })).error.code, -32602);
    assert.equal((await s.chamar(56, 'ping', [])).error.code, -32602);
    const invalido = await s.esperar(51);
    assert.equal(invalido.error.code, -32600);
    await s.chamar(57, 'ping');
    const sinais = s.recebidas.filter((m) => m.id === null);
    assert.deepEqual(sinais.map((m) => m.error.code).sort(), [-32700, -32600].sort());
    assert.equal(s.recebidas.some((m) => m.id === 50), false, 'o lote não é executado');
    assert.deepEqual(s.lixo, []);
  } finally {
    s.filho.kill();
  }
});

test('investigar lê o projeto, devolve texto e conteúdo estruturado, e o relatório fica em .contraprova/', async () => {
  const dir = projeto();
  const antes = fotografia(dir);
  const s = iniciarServidor(dir);
  try {
    await s.inicializar();
    const r = await s.chamar(20, 'tools/call', { name: 'investigar', arguments: {} });
    assert.equal(r.result.isError, false);
    assert.equal(r.result.content[0].type, 'text');
    assert.match(r.result.content[0].text, /nada do projeto foi executado/);
    assert.ok(r.result.structuredContent.ecossistemas.includes('node'));
    assert.equal(r.result.structuredContent.totais.arquivosDeTeste, 1);
    assert.ok(fs.existsSync(path.join(dir, '.contraprova', 'relatorio.json')));
    assert.doesNotMatch(r.result.content[0].text, /[A-Z]:\\/, 'sem caminho da máquina na resposta');
    const comArgumento = await s.chamar(21, 'tools/call', { name: 'investigar', arguments: { diretorio: '..' } });
    assert.equal(comArgumento.result.isError, true);
    assert.deepEqual(fotografia(dir), antes, 'o projeto não foi alterado');
  } finally {
    s.filho.kill();
  }
});

test('relatorio: sem relatório é erro de ferramenta; depois de investigar, lê em resumo, markdown e json', async () => {
  const dir = projeto();
  const s = iniciarServidor(dir);
  try {
    await s.inicializar();
    const vazio = await s.chamar(30, 'tools/call', { name: 'relatorio', arguments: {} });
    assert.equal(vazio.result.isError, true);
    assert.match(vazio.result.content[0].text, /Ainda não há relatório/);
    await s.chamar(31, 'tools/call', { name: 'investigar', arguments: {} });
    const resumo = await s.chamar(32, 'tools/call', { name: 'relatorio', arguments: {} });
    assert.equal(resumo.result.isError, false);
    assert.match(resumo.result.content[0].text, /Resumo em linguagem simples/);
    const md = await s.chamar(33, 'tools/call', { name: 'relatorio', arguments: { formato: 'markdown' } });
    assert.match(md.result.content[0].text, /^# /m);
    const js = await s.chamar(34, 'tools/call', { name: 'relatorio', arguments: { formato: 'json' } });
    assert.equal(js.result.structuredContent.comando, 'investigar');
    assert.equal(JSON.parse(js.result.content[0].text).comando, 'investigar');
    const ruim = await s.chamar(35, 'tools/call', { name: 'relatorio', arguments: { formato: 'xml' } });
    assert.equal(ruim.result.isError, true);
    const extra = await s.chamar(36, 'tools/call', { name: 'relatorio', arguments: { arquivo: '/etc/passwd' } });
    assert.equal(extra.result.isError, true);
  } finally {
    s.filho.kill();
  }
});

test('verificar: roda de verdade, devolve a decisão, não aprova sem prova, escreve só em .contraprova/ e recusa argumentos perigosos', { timeout: 400000 }, async () => {
  const dir = projeto();
  const antes = fotografia(dir);
  const s = iniciarServidor(dir);
  try {
    await s.inicializar();
    const r = await s.chamar(40, 'tools/call', { name: 'verificar', arguments: { sem_prova: true } });
    assert.equal(r.result.isError, false, JSON.stringify(r.result.content));
    const e = r.result.structuredContent;
    assert.equal(e.decisao, 'inconclusivo', 'sem a prova de eficácia nunca é aprovado');
    assert.equal(e.codigoDeSaida, 2);
    assert.ok(e.motivos.length > 0);
    assert.match(r.result.content[0].text, /Decisão: INCONCLUSIVO/);
    assert.match(r.result.content[0].text, /não prova que o código está sem erros|consultivo|recomenda/i);
    const relatorio = JSON.parse(fs.readFileSync(path.join(dir, '.contraprova', 'relatorio.json'), 'utf8'));
    assert.equal(relatorio.decisao, 'inconclusivo');
    assert.equal(relatorio.execucoes.filter((x) => x.tipo === 'testes').length, 1, 'os testes rodaram de verdade');
    assert.deepEqual(fotografia(dir), antes, 'nenhum arquivo do projeto fora de .contraprova/ foi criado ou alterado');
    // O que o agente não pode pedir.
    for (const [id, args] of [
      [41, { comando: 'echo ok' }],
      [42, { gerador: 'node x.js' }],
      [43, { base: '--output=/tmp/x' }],
      [44, { base: 'a b' }],
      [45, { mutantes: 0 }],
      [46, { mutantes: '3' }],
      [47, { isolamento: 'nuvem' }],
      [48, { sem_prova: 'sim' }],
      [49, { base: 'main', sem_base: true }],
    ]) {
      const x = await s.chamar(id, 'tools/call', { name: 'verificar', arguments: args });
      assert.equal(x.result.isError, true, `deveria recusar ${JSON.stringify(args)}`);
    }
    assert.deepEqual(fotografia(dir), antes);
  } finally {
    s.filho.kill();
  }
});

test('verificar com a prova completa devolve decisão e relatório; ping responde enquanto roda e uma segunda chamada é recusada', { timeout: 400000 }, async () => {
  const dir = projeto();
  const s = iniciarServidor(dir);
  try {
    await s.inicializar();
    s.enviar({ jsonrpc: '2.0', id: 60, method: 'tools/call', params: { name: 'verificar', arguments: {} } });
    s.enviar({ jsonrpc: '2.0', id: 61, method: 'ping' });
    s.enviar({ jsonrpc: '2.0', id: 62, method: 'tools/call', params: { name: 'verificar', arguments: { sem_prova: true } } });
    const ping = await s.esperar(61);
    const segunda = await s.esperar(62);
    const primeira = await s.esperar(60);
    assert.deepEqual(ping.result, {});
    assert.ok(s.recebidas.indexOf(ping) < s.recebidas.indexOf(primeira), 'o ping foi respondido antes de a verificação terminar');
    assert.equal(segunda.result.isError, true);
    assert.match(segunda.result.content[0].text, /em andamento/);
    assert.equal(primeira.result.isError, false, JSON.stringify(primeira.result.content));
    assert.ok(['aprovado', 'bloqueado', 'inconclusivo'].includes(primeira.result.structuredContent.decisao));
    assert.equal(primeira.result.structuredContent.decisao, 'aprovado', JSON.stringify(primeira.result.structuredContent.motivos));
    assert.equal(primeira.result.structuredContent.codigoDeSaida, 0);
    const lido = await s.chamar(63, 'tools/call', { name: 'relatorio', arguments: {} });
    assert.match(lido.result.content[0].text, /APROVADO/);
  } finally {
    s.filho.kill();
  }
});

test('argumentosDoVerificar converte só o que é permitido', () => {
  assert.deepEqual(argumentosDoVerificar({ base: 'main', mutantes: 5, sem_prova: true, tempo_limite: 30, isolamento: 'conteiner', projeto_inteiro: true }).argv, ['--base', 'main', '--sem-prova', '--projeto-inteiro', '--mutantes', '5', '--tempo-limite', '30', '--isolamento', 'conteiner']);
  assert.deepEqual(argumentosDoVerificar({}).argv, []);
  assert.deepEqual(argumentosDoVerificar({ sem_prova: false }).argv, []);
  for (const ruim of [{ base: '-x' }, { base: '' }, { base: 'a;b' }, { base: 5 }, { comando: 'x' }, { mutantes: 1.5 }, { tempo_limite: -1 }]) {
    assert.ok(argumentosDoVerificar(ruim).erro, `deveria recusar ${JSON.stringify(ruim)}`);
  }
});

test('a CLI recusa opções no "mcp" e pasta inexistente', () => {
  assert.equal(cli(['mcp', '--json']).codigo, 3);
  assert.match(cli(['mcp', '--saida', 'x']).stderr, /não aceita opções/);
  assert.equal(cli(['mcp', path.join(projeto(), 'nao-existe')]).codigo, 3);
});
