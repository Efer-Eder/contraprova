// Isolamento da execução: o modo "nenhum" (o código roda na máquina) e o modo "conteiner" (cada execução num
// contêiner, sobre uma cópia, sem rede e sem o ambiente do usuário). A sonda em motor/exemplos/isolamento-sonda
// mede o que cada modo deixa o código alcançar. Os testes que precisam do Docker rodam só onde ele responde e a
// imagem do adaptador já está baixada; onde não, ficam como "skip" com o motivo (e o motivo vai para o stderr).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { BIN, EXEMPLOS, PACKAGE_JSON_TESTE, cliJson, copiarExemplo, criarProjeto, hashDaArvore, pastaTemporaria } from './ajuda.js';
import { enfraquecimentos, validarConfiguracao } from '../src/configuracao.js';
import { decidir } from '../src/decidir.js';
import { executar } from '../src/executar.js';
import {
  ARGUMENTOS_FIXOS_DO_CONTEINER,
  copiarParaConteiner,
  criarContextoDeIsolamento,
  detectarMotor,
  inspecionarImagem,
  planoDoConteiner,
  referenciaDeImagemValida,
  variaveisParaOConteiner,
} from '../src/isolamento.js';
import { ADAPTADORES, validarAdaptador } from '../src/ecossistemas/index.js';

const IMAGEM_DO_NODE = ADAPTADORES.find((a) => a.id === 'node').imagemDeConteiner;

/** O Docker responde e a imagem do adaptador do Node.js já está baixada? Devolve o motivo de não estar. */
function prontoParaConteiner() {
  const motor = detectarMotor();
  if (!motor.ok) return { ok: false, motivo: motor.motivo };
  const imagem = inspecionarImagem(motor, IMAGEM_DO_NODE);
  if (!imagem.ok) return { ok: false, motivo: imagem.motivo };
  return { ok: true, motor, imagem };
}

const PRONTO = prontoParaConteiner();
const SKIP = PRONTO.ok ? false : `contêiner indisponível neste ambiente: ${PRONTO.motivo}`;
if (!PRONTO.ok) process.stderr.write(`AVISO: os testes do modo contêiner foram PULADOS (nada foi medido neste ambiente): ${PRONTO.motivo}\n`);

const motorDisponivel = detectarMotor().ok;
const SKIP_SEM_MOTOR = motorDisponivel ? false : 'nenhum motor de contêiner respondendo neste ambiente';

/** Como "cli", mas sem bloquear o processo de teste: a sonda se conecta a um servidor que roda aqui. */
function cliAssincrono(args, { env = {} } = {}) {
  const saida = pastaTemporaria('cp-saida-');
  return new Promise((resolver) => {
    const f = spawn(process.execPath, [BIN, ...args, '--json', '--saida', saida], { windowsHide: true, env: { ...process.env, ...env } });
    let out = '';
    let err = '';
    f.stdout.on('data', (b) => (out += b));
    f.stderr.on('data', (b) => (err += b));
    const limite = setTimeout(() => f.kill(), 280000);
    f.on('close', (codigo) => {
      clearTimeout(limite);
      let json = null;
      try {
        json = JSON.parse(out);
      } catch {
        // o teste que chamou falha com a saída bruta
      }
      resolver({ codigo, stdout: out, stderr: err, json, saida });
    });
  });
}

/** Lê as linhas "SONDA chave=valor" da saída da execução dos testes. */
function lerSonda(saida) {
  const texto = fs.readFileSync(path.join(saida, 'execucoes', '001-testes.txt'), 'utf8');
  const achados = {};
  // O Node.js 22 imprime a saída do teste como comentário TAP ("# SONDA ..."); o 24 imprime a linha pura.
  for (const m of texto.matchAll(/^(?:# )?SONDA ([\w-]+)=(\S+)$/gm)) achados[m[1]] = m[2];
  return achados;
}

/**
 * Primeiro endereço IPv4 de rede da máquina (não é o loopback). No Docker Desktop o loopback da máquina é
 * inalcançável de dentro de qualquer contêiner, então só ele não distinguiria o --network=none da rede padrão.
 */
function enderecoDaMaquina() {
  for (const lista of Object.values(os.networkInterfaces())) {
    for (const i of lista ?? []) if (i.family === 'IPv4' && !i.internal) return i.address;
  }
  return null;
}

/** Prepara a sonda: projeto, arquivo canário fora dele e servidor local que conta as conexões. */
async function prepararSonda() {
  const dir = copiarExemplo('isolamento-sonda');
  const fora = pastaTemporaria('cp-fora-');
  const canario = path.join(fora, 'canario.txt');
  fs.writeFileSync(canario, 'conteudo que so existe fora da pasta do projeto\n');
  let conexoes = 0;
  const abertas = new Set();
  const servidor = net.createServer((s) => {
    conexoes += 1;
    abertas.add(s);
    s.on('error', () => {});
    s.on('close', () => abertas.delete(s));
    s.end();
  });
  await new Promise((ok) => servidor.listen(0, '0.0.0.0', ok));
  const host = enderecoDaMaquina();
  const env = {
    CP_SONDA_CANARIO: canario,
    CP_SONDA_PORTA: String(servidor.address().port),
    CP_SONDA_HOST: host ?? '127.0.0.1',
    CP_SONDA_SEGREDO: 'segredo-que-nao-pode-chegar-3c1d',
  };
  return {
    dir,
    env,
    host,
    conexoes: () => conexoes,
    // Destrói as conexões que sobraram: sem isso o close do servidor pode nunca terminar.
    fechar: () => {
      for (const s of abertas) s.destroy();
      return new Promise((ok) => servidor.close(() => ok()));
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Sem contêiner: o que o motor decide sem precisar do Docker

test('a sonda, no modo nenhum, alcança o arquivo fora da pasta, a rede e a pasta original (o teste detecta)', async () => {
  const s = await prepararSonda();
  try {
    const r = await cliAssincrono(['verificar', s.dir, '--sem-prova', '--isolamento', 'nenhum'], { env: s.env });
    assert.equal(r.codigo, 2, r.stdout + r.stderr); // --sem-prova nunca aprova
    const achados = lerSonda(r.saida);
    assert.equal(achados['arquivo-externo'], 'lido');
    assert.equal(achados.rede, 'conectou');
    assert.equal(achados['escrita-na-pasta'], 'gravou');
    assert.ok(s.conexoes() >= 1, 'o servidor local deveria ter recebido a conexão da sonda');
    assert.ok(fs.existsSync(path.join(s.dir, 'marca-da-sonda.txt')), 'no modo nenhum a execução principal roda na pasta original');
    // O filtro do ambiente protege nos dois modos: a variável não declarada não chega.
    assert.equal(achados['variavel-nao-declarada'], 'ausente');
    assert.equal(r.json.isolamento.modo, 'nenhum');
    assert.equal(r.json.isolamento.isolamento, false);
    assert.equal(r.json.seguranca.isolamento, false);
    assert.match(r.json.isolamento.aviso, /Nenhum isolamento/);
    const naoProtege = r.json.isolamento.tabela.filter((t) => t.protegido === 'não').map((t) => t.item);
    assert.ok(naoProtege.some((i) => /fora do projeto/.test(i)));
    assert.ok(naoProtege.some((i) => /Rede/.test(i)));
    const md = fs.readFileSync(path.join(r.saida, 'relatorio.md'), 'utf8');
    assert.match(md, /## Isolamento/);
    assert.match(md, /Isto não é isolamento/);
  } finally {
    await s.fechar();
  }
});

test('--herdar-ambiente no modo nenhum entrega a variável secreta à sonda (prova que o teste enxerga o vazamento)', async () => {
  const s = await prepararSonda();
  try {
    const r = await cliAssincrono(['verificar', s.dir, '--sem-prova', '--herdar-ambiente'], { env: s.env });
    assert.equal(lerSonda(r.saida)['variavel-nao-declarada'], 'lido');
    assert.equal(JSON.stringify(r.json).includes('segredo-que-nao-pode-chegar-3c1d'), false);
  } finally {
    await s.fechar();
  }
});

test('o padrão é nenhum, e o relatório diz isso sem chamar de isolamento', () => {
  const r = cliJson(['verificar', copiarExemplo('correto'), '--sem-prova']);
  assert.equal(r.json.isolamento.modo, 'nenhum');
  assert.equal(r.json.isolamento.origemDoModo, 'padrão do motor');
  assert.equal(r.json.opcoes.isolamento, 'nenhum');
});

test('sem motor de contêiner, --isolamento conteiner é inconclusivo e NÃO executa nada (nunca cai para sem isolamento)', () => {
  const dir = criarProjeto({
    'package.json': JSON.stringify({ name: 'p', version: '0.0.0', private: true, type: 'module', scripts: { test: 'node --test' } }),
    'src/a.js': 'export const a = 1;\n',
    'test/a.test.js': "import test from 'node:test';\nimport fs from 'node:fs';\nimport { a } from '../src/a.js';\ntest('a', () => {\n  fs.writeFileSync('executou.txt', String(a));\n});\n",
  });
  const vazio = pastaTemporaria('cp-path-vazio-');
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^path$/i.test(k)) delete env[k];
  env.PATH = vazio;
  const saida = pastaTemporaria('cp-saida-');
  const r = spawnSync(process.execPath, [BIN, 'verificar', dir, '--isolamento', 'conteiner', '--json', '--saida', saida], { encoding: 'utf8', env, windowsHide: true, timeout: 120000 });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  const json = JSON.parse(r.stdout);
  assert.equal(json.decisao, 'inconclusivo');
  assert.match(json.motivos.join('\n'), /Nenhum motor de contêiner \(docker ou podman\) foi encontrado/);
  assert.match(json.motivos.join('\n'), /isolamento pedido não estava disponível/);
  assert.equal(json.execucoes.length, 0, 'nenhuma execução pode ter acontecido');
  assert.equal(fs.existsSync(path.join(dir, 'executou.txt')), false, 'o teste do projeto não pode ter rodado sem isolamento');
  assert.equal(json.isolamento.isolamento, false);
  assert.equal(json.seguranca.isolamento, false);
});

test('detectarMotor: o primeiro encontrado vence, e um que existe mas não responde não vira "sem isolamento"', () => {
  const chamadas = [];
  const falso = (respostas) => (nome, args) => {
    chamadas.push([nome, ...args].join(' '));
    const r = respostas[`${nome} ${args[0]}`];
    return r ?? { error: Object.assign(new Error('não achou'), { code: 'ENOENT' }), status: null, stdout: '', stderr: '' };
  };
  const tudo = detectarMotor(null, falso({ 'docker --version': { status: 0, stdout: 'Docker version 99.0.0\n', stderr: '' }, 'docker info': { status: 0, stdout: 'ok', stderr: '' }, 'podman --version': { status: 0, stdout: 'podman version 9\n', stderr: '' } }));
  assert.deepEqual(tudo, { ok: true, nome: 'docker', versao: 'Docker version 99.0.0' });
  const soPodman = detectarMotor(null, falso({ 'podman --version': { status: 0, stdout: 'podman version 9\n', stderr: '' }, 'podman info': { status: 0, stdout: 'ok', stderr: '' } }));
  assert.equal(soPodman.nome, 'podman');
  const parado = detectarMotor(null, falso({ 'docker --version': { status: 0, stdout: 'Docker version 99.0.0\n', stderr: '' }, 'docker info': { status: 1, stdout: '', stderr: 'Cannot connect to the Docker daemon' }, 'podman --version': { status: 0, stdout: 'podman version 9\n', stderr: '' } }));
  assert.equal(parado.ok, false);
  assert.match(parado.motivo, /foi encontrado \(Docker version 99\.0\.0\), mas não respondeu: Cannot connect to the Docker daemon/);
  assert.match(parado.motivo, /Inicie o docker/);
  const nenhum = detectarMotor(null, falso({}));
  assert.equal(nenhum.ok, false);
  const pedido = detectarMotor('podman', falso({ 'docker --version': { status: 0, stdout: 'Docker version 99.0.0\n', stderr: '' } }));
  assert.equal(pedido.ok, false);
  assert.match(pedido.motivo, /"podman" não foi encontrado/);
});

test('imagem que não existe localmente: inconclusivo com a instrução de pull, sem baixar nada e sem rodar o teste', { skip: SKIP_SEM_MOTOR }, () => {
  const dir = criarProjeto({
    'package.json': PACKAGE_JSON_TESTE,
    'src/a.js': 'export const a = 1;\n',
    'test/a.test.js': "import test from 'node:test';\nimport fs from 'node:fs';\ntest('a', () => {\n  fs.writeFileSync('executou.txt', 'x');\n});\n",
  });
  const imagem = 'contraprova-imagem-inexistente:0.0.0';
  const r = cliJson(['verificar', dir, '--isolamento', 'conteiner', '--imagem', imagem, '--sem-prova']);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo');
  assert.match(r.json.motivos.join('\n'), new RegExp(`docker pull ${imagem}`));
  assert.match(r.json.motivos.join('\n'), /nunca baixa imagem sozinho/);
  assert.equal(r.json.execucoes.length, 0);
  assert.equal(fs.existsSync(path.join(dir, 'executou.txt')), false);
  const existe = spawnSync(r.json.isolamento.motor.nome, ['image', 'inspect', imagem], { windowsHide: true });
  assert.notEqual(existe.status, 0, 'o motor não pode ter baixado a imagem');
});

test('ecossistema sem imagem padrão exige --imagem (inconclusivo, nunca sem isolamento)', { skip: SKIP_SEM_MOTOR }, () => {
  const dir = criarProjeto({ 'Makefile': 'test:\n\techo ok\n' });
  const r = cliJson(['verificar', dir, '--isolamento', 'conteiner', '--comando', 'echo ok', '--sem-prova']);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.match(r.json.motivos.join('\n'), /Informe uma com --imagem/);
  assert.equal(r.json.execucoes.length, 0);
});

test('opções do contêiner: valores inválidos e uso fora do modo são erro de uso, não são ignorados', () => {
  const dir = criarProjeto({ 'package.json': PACKAGE_JSON_TESTE });
  for (const args of [
    ['verificar', dir, '--isolamento', 'vm'],
    ['verificar', dir, '--isolamento', 'conteiner', '--motor-de-conteiner', 'lxc'],
    ['verificar', dir, '--isolamento', 'conteiner', '--imagem', '--privileged'],
    ['verificar', dir, '--imagem', 'node'],
    ['verificar', dir, '--motor-de-conteiner', 'docker'],
    ['investigar', dir, '--isolamento', 'conteiner'],
  ]) {
    const r = cliJson(args);
    assert.equal(r.codigo, 3, `${args.join(' ')}: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, /Erro de uso/);
  }
});

test('contraprova.json aceita "isolamento" e "imagemDeConteiner" e recusa valores inválidos', () => {
  assert.equal(validarConfiguracao('{"esquema":1,"isolamento":"conteiner","imagemDeConteiner":"node@sha256:abc"}').ok, true);
  assert.match(validarConfiguracao('{"esquema":1,"isolamento":"vm"}').erro, /"isolamento" precisa ser um destes modos/);
  assert.match(validarConfiguracao('{"esquema":1,"imagemDeConteiner":"--privileged"}').erro, /"imagemDeConteiner"/);
  assert.match(validarConfiguracao('{"esquema":1,"imagemDeConteiner":"a b"}').erro, /"imagemDeConteiner"/);
  assert.equal(referenciaDeImagemValida('node@sha256:' + 'a'.repeat(64)), true);
  assert.equal(referenciaDeImagemValida('-v'), false);
});

test('desligar o isolamento por contêiner ou trocar a imagem no contraprova.json conta como enfraquecimento', () => {
  const antes = { comandoDeTeste: null, isolamento: 'conteiner', imagemDeConteiner: 'node@sha256:aaa' };
  const desligado = enfraquecimentos(antes, { comandoDeTeste: null }, null);
  assert.ok(desligado.some((a) => /isolamento por contêiner foi desligado/.test(a)), desligado.join('\n'));
  const trocada = enfraquecimentos(antes, { comandoDeTeste: null, isolamento: 'conteiner', imagemDeConteiner: 'outra@sha256:bbb' }, null);
  assert.ok(trocada.some((a) => /imagem do contêiner mudou/.test(a)), trocada.join('\n'));
  assert.deepEqual(enfraquecimentos(antes, { ...antes }, null), []);
  assert.deepEqual(enfraquecimentos({ comandoDeTeste: null }, { comandoDeTeste: null, isolamento: 'conteiner' }, null), []);
});

test('os adaptadores com imagem de contêiner a fixam por digest', () => {
  for (const a of ADAPTADORES) {
    assert.deepEqual(validarAdaptador(a), []);
    assert.match(a.imagemDeConteiner, /^[a-z]+@sha256:[0-9a-f]{64}$/, `${a.id}: a imagem padrão precisa ser fixada por digest`);
  }
});

test('o plano do contêiner tem as proteções, não leva a pasta original nem valores de variáveis para a linha de comando', () => {
  const raiz = pastaTemporaria('cp-raiz-');
  fs.mkdirSync(path.join(raiz, 'sub'));
  const plano = planoDoConteiner({ motor: 'docker', imagemId: 'a'.repeat(64), raiz }, 'npm test', path.join(raiz, 'sub'), {
    PATH: 'C:\\Windows', HOME: '/home/alguem', TEMP: 'C:\\Temp', SYSTEMROOT: 'C:\\Windows', LANG: 'pt_BR.UTF-8', CI: 'true', DECLARADA: 'valor-secreto-9e', VIRTUAL_ENV: '/x/.venv', 'ProgramFiles(x86)': 'C:\\x',
  });
  plano.concluido();
  const linha = plano.args.join(' ');
  for (const f of ARGUMENTOS_FIXOS_DO_CONTEINER) assert.ok(plano.args.includes(f), `falta ${f}`);
  for (const f of ['--network=none', '--cap-drop=ALL', '--security-opt=no-new-privileges', '--read-only', '--pull=never', '--rm']) assert.ok(plano.args.includes(f), f);
  assert.ok(/--user \d+:\d+/.test(linha));
  assert.ok(linha.includes('--workdir /work/sub'));
  assert.ok(linha.includes(`type=bind,source=${raiz},target=/work`));
  assert.equal(linha.includes('valor-secreto-9e'), false, 'o valor da variável não pode aparecer nos argumentos');
  assert.equal(plano.env.DECLARADA, 'valor-secreto-9e');
  assert.ok(plano.args.includes('DECLARADA'));
  for (const so of ['VIRTUAL_ENV', 'PATH', 'HOME', 'TEMP', 'SYSTEMROOT']) assert.equal(plano.args.includes(so), false, `${so} descreve a máquina e não pode entrar no contêiner`);
  assert.equal(plano.args.includes('ProgramFiles(x86)'), false);
  assert.deepEqual(Object.keys(variaveisParaOConteiner({ PATH: 'x', HOME: 'y', LANG: 'pt', 'A-B': '1', DOCKER_HOST: 'h', MEU: 'v' })).sort(), ['LANG', 'MEU']);
  assert.throws(() => planoDoConteiner({ motor: 'docker', imagemId: 'a'.repeat(64), raiz }, 'x', path.join(raiz, '..'), {}), /fora da cópia/);
});

test('a cópia para o contêiner leva node_modules e tira .env, .git, ambiente virtual do Python e links fora da cópia', () => {
  const dir = criarProjeto({
    'package.json': PACKAGE_JSON_TESTE,
    'src/a.js': 'export const a = 1;\n',
    '.env': 'SEGREDO=1\n',
    '.env.example': 'SEGREDO=\n',
    '.git/config': 'x',
    '.venv/bin/python': 'x',
    'dist/saida.js': 'x',
    'node_modules/pkg/index.js': 'export default 1;\n',
    'node_modules/pkg/.env': 'x',
    'sub/node_modules/outro/index.js': 'x',
  });
  const destino = path.join(pastaTemporaria('cp-copia-'), 'projeto');
  const info = copiarParaConteiner(dir, destino);
  const existe = (rel) => fs.existsSync(path.join(destino, ...rel.split('/')));
  assert.ok(existe('src/a.js'));
  assert.ok(existe('.env.example'));
  assert.ok(existe('node_modules/pkg/index.js'));
  assert.ok(existe('sub/node_modules/outro/index.js'));
  for (const fora of ['.env', '.git', '.venv', 'dist']) assert.equal(existe(fora), false, `${fora} não pode ser copiado`);
  assert.deepEqual(info.omitidosDeAmbiente, ['.env']);
  assert.deepEqual(info.dependenciasCopiadas, ['node_modules', 'sub/node_modules']);
  assert.equal(hashDaArvore(dir).length, 64);
});

test('decidir: a observação do escopo não faz o texto terminar com dois pontos finais', () => {
  const prova = {
    executada: true,
    mutantes: [{ resultado: 'detectado', arquivo: 'src/a.js' }],
    sentinela: { passou: true },
    baseFinal: { passou: true },
    orcamento: { reduzido: false, utilizados: 1, candidatos: 1, padrao: 10 },
    escopo: { regra: 'pastas-de-codigo-fonte', observacao: 'Os arquivos alterados em relação à base não têm pontos de mutação: a amostra vale para o projeto todo.' },
  };
  const r = decidir({
    investigacao: { totais: { arquivosDeTeste: 1, testesIgnorados: 0 }, ecossistemas: ['node'], reconhecidosPeloNome: [] },
    ecossistemas: null,
    execucao: { codigo: 0, testesExecutados: 1 },
    comandoUsado: 'npm test',
    provaDesligada: false,
    prova,
    comparacao: { ok: true, suspeitas: [] },
    base: 'HEAD',
    origemDoOrcamento: 'padrão do motor',
  });
  assert.match(r.escopo.descricao, /a amostra vale para o projeto todo$/);
  assert.equal(r.escopo.descricao.endsWith('.'), false);
  assert.equal(`Escopo da decisão: ${r.escopo.descricao}.`.includes('..'), false);
});

// ---------------------------------------------------------------------------------------------------------------
// Com contêiner (só onde o Docker responde e a imagem do Node.js já está baixada)

/** Controle: o mesmo servidor, alcançado de um contêiner com a rede padrão (sem --network=none). */
function controleDeRede(s) {
  const script = "const s=require('net').connect({port:Number(process.env.P),host:process.env.H});s.on('connect',()=>{console.log('conectou');process.exit(0)});s.on('error',()=>{console.log('falhou');process.exit(0)});setTimeout(()=>{console.log('falhou');process.exit(0)},4000)";
  const r = spawnSync(PRONTO.motor.nome, ['run', '--rm', '--pull=never', '-e', `P=${s.env.CP_SONDA_PORTA}`, '-e', `H=${s.host}`, '--entrypoint', 'node', PRONTO.imagem.id, '-e', script], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
  return r.stdout.trim();
}

test('a sonda, no modo conteiner, não alcança o arquivo fora da cópia, a rede, a pasta original nem a variável secreta', { skip: SKIP }, async () => {
  const s = await prepararSonda();
  try {
    // Controle: sem o --network=none o mesmo contêiner alcança o servidor, então "falhou" abaixo significa algo.
    let controle = 'sem-endereco-de-rede';
    if (s.host) {
      controle = controleDeRede(s);
      await new Promise((ok) => setTimeout(ok, 200));
    }
    const comControle = controle === 'conectou';
    if (!comControle) process.stderr.write(`AVISO: o controle de rede não alcançou o servidor (${controle}); a medição de rede deste teste fica sem prova de que a sonda alcançaria a rede sem o isolamento.\n`);
    const conexoesDoControle = s.conexoes();
    if (comControle) assert.equal(conexoesDoControle >= 1, true, 'o servidor deveria ter visto o controle');
    const antes = hashDaArvore(s.dir);
    const r = await cliAssincrono(['verificar', s.dir, '--sem-prova', '--isolamento', 'conteiner'], { env: s.env });
    assert.equal(r.codigo, 2, r.stdout + r.stderr); // --sem-prova nunca aprova
    assert.equal(r.json.execucaoDosTestes.codigoDeSaida, 0, 'a suíte da sonda passou dentro do contêiner');
    const achados = lerSonda(r.saida);
    assert.equal(achados['arquivo-externo'], 'bloqueado');
    assert.equal(achados.rede, 'falhou');
    assert.equal(achados['variavel-nao-declarada'], 'ausente');
    assert.equal(achados['escrita-na-pasta'], 'gravou', 'a sonda grava, mas na cópia');
    assert.equal(comControle || process.env.CI === undefined, true, 'na CI o controle de rede precisa alcançar o servidor, senão a medição não vale');
    assert.equal(s.conexoes(), conexoesDoControle, 'o servidor da máquina não pode ter recebido conexão da execução isolada');
    assert.equal(fs.existsSync(path.join(s.dir, 'marca-da-sonda.txt')), false, 'a pasta original não pode ter sido tocada');
    assert.equal(hashDaArvore(s.dir), antes, 'a pasta original ficou idêntica');
    // Relatório: motor, imagem com digest, flags e tabela.
    const iso = r.json.isolamento;
    assert.equal(iso.modo, 'conteiner');
    assert.equal(iso.isolamento, true);
    assert.equal(iso.motor.nome, PRONTO.motor.nome);
    assert.match(iso.motor.versao, /\d/);
    assert.equal(iso.imagens.length, 1);
    assert.equal(iso.imagens[0].referencia, IMAGEM_DO_NODE);
    assert.match(iso.imagens[0].id, /^sha256:[0-9a-f]{64}$/);
    assert.equal(iso.imagens[0].fixadaPorDigest, true);
    assert.ok(iso.argumentos.includes('--network=none'));
    assert.ok(iso.tabela.some((t) => /Kernel/.test(t.item) && t.protegido === 'não'));
    assert.equal(r.json.seguranca.isolamento, true);
    assert.match(r.json.seguranca.aviso, /Contêiner não é máquina virtual/);
    const md = fs.readFileSync(path.join(r.saida, 'relatorio.md'), 'utf8');
    assert.match(md, /## Isolamento/);
    assert.match(md, /--network=none/);
    assert.match(md, /Kernel da máquina \(fuga do contêiner\) \| não/);
    assert.equal(JSON.stringify(r.json).includes('segredo-que-nao-pode-chegar-3c1d'), false);
  } finally {
    await s.fechar();
  }
});

test('--herdar-ambiente no modo conteiner entrega a variável herdada (escolha explícita), mas o resto continua bloqueado', { skip: SKIP }, async () => {
  const s = await prepararSonda();
  try {
    const r = await cliAssincrono(['verificar', s.dir, '--sem-prova', '--isolamento', 'conteiner', '--herdar-ambiente'], { env: s.env });
    const achados = lerSonda(r.saida);
    assert.equal(achados['variavel-nao-declarada'], 'lido');
    assert.equal(achados['arquivo-externo'], 'bloqueado');
    assert.equal(achados.rede, 'falhou');
    assert.equal(s.conexoes(), 0);
  } finally {
    await s.fechar();
  }
});

test('o isolamento pode vir do contraprova.json, e a linha de comando vence', { skip: SKIP }, () => {
  const dir = copiarExemplo('correto');
  fs.writeFileSync(path.join(dir, 'contraprova.json'), `${JSON.stringify({ esquema: 1, comandoDeTeste: null, isolamento: 'conteiner' }, null, 2)}\n`);
  const doArquivo = cliJson(['verificar', dir, '--sem-prova']);
  assert.equal(doArquivo.json.isolamento.modo, 'conteiner');
  assert.equal(doArquivo.json.isolamento.origemDoModo, 'contraprova.json');
  const cmd = cliJson(['verificar', dir, '--sem-prova', '--isolamento', 'nenhum']);
  assert.equal(cmd.json.isolamento.modo, 'nenhum');
  assert.equal(cmd.json.isolamento.origemDoModo, 'linha de comando');
});

test('verificar completo no contêiner: o exemplo correto é aprovado e toda execução (base, sentinela, defeitos, base final) rodou lá dentro', { skip: SKIP }, () => {
  const dir = copiarExemplo('correto');
  const antes = hashDaArvore(dir);
  const r = cliJson(['verificar', dir, '--isolamento', 'conteiner']);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'aprovado');
  const tipos = r.json.execucoes.map((e) => e.tipo);
  for (const t of ['testes', 'prova-base', 'sentinela', 'prova-base-final']) assert.ok(tipos.includes(t), `faltou a execução ${t}`);
  assert.ok(tipos.some((t) => t.startsWith('mutante-')));
  assert.equal(hashDaArvore(dir), antes, 'a pasta original ficou idêntica');
  // As saídas gravadas são do Node dentro do contêiner (Linux), não da máquina.
  const saida = fs.readFileSync(path.join(r.saida, 'execucoes', '001-testes.txt'), 'utf8');
  assert.ok(saida.length > 0);
  assert.equal(r.json.isolamento.copia.copias >= 2, true);
  assert.equal(fs.existsSync(path.join(dir, 'node_modules')), false);
  const vivos = spawnSync(PRONTO.motor.nome, ['ps', '-a', '--filter', `name=contraprova-${r.pid}-`, '--format', '{{.Names}}'], { encoding: 'utf8', windowsHide: true });
  assert.equal(vivos.stdout.trim(), '', 'nenhum contêiner do motor pode ter ficado');
});

test('dependências em node_modules vão na cópia e funcionam sem rede', { skip: SKIP }, () => {
  const dir = criarProjeto({
    'package.json': PACKAGE_JSON_TESTE,
    'node_modules/pacote-local/package.json': '{"name":"pacote-local","version":"1.0.0","type":"module","main":"index.js"}',
    'node_modules/pacote-local/index.js': 'export const dobro = (n) => n * 2;\n',
    'src/a.js': "import { dobro } from 'pacote-local';\nexport const quatro = dobro(2);\n",
    'test/a.test.js': "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { quatro } from '../src/a.js';\ntest('a', () => {\n  assert.equal(quatro, 4);\n});\n",
  });
  const r = cliJson(['verificar', dir, '--isolamento', 'conteiner', '--sem-prova']);
  assert.equal(r.json.execucaoDosTestes.codigoDeSaida, 0, r.stdout + r.stderr);
  assert.deepEqual(r.json.isolamento.copia.dependenciasCopiadas, ['node_modules']);
});

test('dependência que falta dentro do contêiner é falha de ambiente: inconclusivo, não bloqueado', { skip: SKIP }, () => {
  const dir = criarProjeto({
    'package.json': PACKAGE_JSON_TESTE,
    'src/a.js': "import { dobro } from 'pacote-que-nao-esta-na-copia';\nexport const quatro = dobro(2);\n",
    'test/a.test.js': "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { quatro } from '../src/a.js';\ntest('a', () => {\n  assert.equal(quatro, 4);\n});\n",
  });
  const r = cliJson(['verificar', dir, '--isolamento', 'conteiner', '--sem-prova']);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo');
  assert.match(r.json.motivos.join('\n'), /falha de ambiente/);
});

test('suíte que de fato falha por comportamento continua bloqueada no contêiner', { skip: SKIP }, () => {
  const r = cliJson(['verificar', copiarExemplo('teste-falhando'), '--isolamento', 'conteiner', '--sem-prova']);
  assert.equal(r.codigo, 1, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'bloqueado');
});

test('monorepo no contêiner: cada unidade roda na pasta dela, e a unidade que falha bloqueia', { skip: SKIP }, () => {
  const r = cliJson(['verificar', copiarExemplo('monorepo-teste-falhando'), '--isolamento', 'conteiner', '--sem-prova']);
  assert.equal(r.codigo, 1, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'bloqueado');
  const testes = r.json.execucoes.filter((e) => e.tipo === 'testes');
  assert.ok(testes.length >= 3, `esperava uma execução por unidade com código, vieram ${testes.length}`);
  assert.deepEqual(r.json.isolamento.imagens.map((i) => i.referencia), [IMAGEM_DO_NODE]);
});

const IMAGEM_DO_PYTHON = ADAPTADORES.find((a) => a.id === 'python').imagemDeConteiner;
const SKIP_PYTHON = SKIP || (inspecionarImagem(PRONTO.motor, IMAGEM_DO_PYTHON).ok ? false : `a imagem do Python (${IMAGEM_DO_PYTHON}) não está baixada neste ambiente`);
if (!SKIP && SKIP_PYTHON) process.stderr.write(`AVISO: teste de monorepo Node.js e Python PULADO: ${SKIP_PYTHON}\n`);

test('monorepo com Node.js e Python no contêiner: cada ecossistema usa a imagem dele e o resultado é aprovado', { skip: SKIP_PYTHON }, () => {
  const r = cliJson(['verificar', copiarExemplo('monorepo-aprovado'), '--isolamento', 'conteiner']);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'aprovado');
  assert.deepEqual(r.json.isolamento.imagens.map((i) => i.referencia).sort(), [IMAGEM_DO_NODE, IMAGEM_DO_PYTHON].sort());
});

test('tempo esgotado no contêiner encerra e remove o contêiner (nenhum fica rodando)', { skip: SKIP }, () => {
  const dir = criarProjeto({
    'package.json': PACKAGE_JSON_TESTE,
    'src/a.js': 'export const a = 1;\n',
    'test/a.test.js': "import test from 'node:test';\ntest('trava', async () => {\n  await new Promise(() => setInterval(() => {}, 1000));\n});\n",
  });
  const r = cliJson(['verificar', dir, '--isolamento', 'conteiner', '--sem-prova', '--tempo-limite', '5']);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.match(r.json.motivos.join('\n'), /tempo limite dos testes estourou/);
  const vivos = spawnSync(PRONTO.motor.nome, ['ps', '-a', '--filter', `name=contraprova-${r.pid}-`, '--format', '{{.Names}}'], { encoding: 'utf8', windowsHide: true });
  assert.equal(vivos.stdout.trim(), '', 'o contêiner da execução que estourou o tempo precisa ter sido removido');
});

test('erro do próprio motor de contêiner (código 125) é erro de execução, nunca "teste falhou"', { skip: SKIP }, async () => {
  const raiz = pastaTemporaria('cp-raiz-');
  const r = await executar('true', { cwd: raiz, tempoLimiteMs: 60000, ambiente: {}, isolamento: { motor: PRONTO.motor.nome, imagemId: '0'.repeat(64), raiz } });
  assert.ok(r.erroDeExecucao, JSON.stringify(r));
  assert.match(r.erroDeExecucao, /não conseguiu iniciar o contêiner/);
});

test('resolver a imagem nunca baixa: imagem ausente devolve a instrução de pull', { skip: SKIP_SEM_MOTOR }, () => {
  const ctx = criarContextoDeIsolamento({ modo: 'conteiner', imagemInformada: 'contraprova-nao-existe:1' });
  const r = ctx.resolver(ADAPTADORES[0]);
  assert.equal(r.ok, false);
  assert.match(r.motivo, /não existe localmente/);
  assert.match(r.motivo, /pull contraprova-nao-existe:1/);
});

test('o exemplo da sonda é um projeto de verdade: a suíte dele passa sozinha e sem preparo só registra "sem-caminho" e "sem-porta"', () => {
  const dir = copiarExemplo('isolamento-sonda');
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  delete env.CP_SONDA_CANARIO;
  delete env.CP_SONDA_PORTA;
  const r = spawnSync(process.execPath, ['--test'], { cwd: dir, encoding: 'utf8', windowsHide: true, env });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /SONDA arquivo-externo=sem-caminho/);
  assert.match(r.stdout, /SONDA rede=sem-porta/);
  assert.equal(r.stdout.includes('SONDA variavel-nao-declarada=lido'), false);
});
