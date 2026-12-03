import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { sha256 } from './util.js';
import { ambienteDosAdaptadores } from './ecossistemas/index.js';
import { planoDoConteiner } from './isolamento.js';

const LIMITE_DE_SAIDA = 20 * 1024 * 1024;

/**
 * Variáveis de ambiente repassadas por padrão ao código do projeto (nomes em maiúsculas; no Windows os
 * nomes não diferenciam maiúsculas). Cada grupo existe porque as ferramentas de teste não funcionam sem ele:
 * - achar programas e a pasta do sistema: PATH, PATHEXT, SYSTEMROOT, WINDIR, COMSPEC, SYSTEMDRIVE, OS;
 * - pastas temporárias e do usuário (cache do npm, do Python e do git): TEMP, TMP, TMPDIR, HOME, USERPROFILE,
 *   APPDATA, LOCALAPPDATA, HOMEDRIVE, HOMEPATH, PROGRAMDATA, PROGRAMFILES (e variantes), ALLUSERSPROFILE, PUBLIC;
 * - arquitetura e CPUs (o Node e o Python consultam no Windows): PROCESSOR_ARCHITECTURE, NUMBER_OF_PROCESSORS;
 * - idioma, fuso e terminal: LANG, LANGUAGE, LC_*, TZ, TERM, SHELL;
 * - o que cada ecossistema pede (campo "ambiente" do adaptador): por exemplo VIRTUAL_ENV e CONDA_PREFIX do Python
 *   (o PATH já aponta para o ambiente virtual; algumas ferramentas conferem);
 * - CI: muda o comportamento de várias ferramentas (cores, modo interativo) e não é segredo.
 * Ficam de fora de propósito: NODE_OPTIONS (pode injetar código com --require), PYTHONPATH, NODE_PATH,
 * npm_config_* (pode guardar token de registro), proxies (podem ter usuário e senha) e tudo que o usuário
 * guardou para outros fins (chaves, tokens, senhas, AWS_*, GITHUB_*). Para repassar algo, declare o nome em
 * "ambiente" no contraprova.json ou use --herdar-ambiente.
 */
export const AMBIENTE_PADRAO = [
  'PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'SYSTEMDRIVE', 'OS',
  'TEMP', 'TMP', 'TMPDIR', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'HOMEDRIVE', 'HOMEPATH',
  'PROGRAMDATA', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'PROGRAMW6432', 'COMMONPROGRAMFILES',
  'COMMONPROGRAMFILES(X86)', 'COMMONPROGRAMW6432', 'ALLUSERSPROFILE', 'PUBLIC',
  'PROCESSOR_ARCHITECTURE', 'NUMBER_OF_PROCESSORS',
  'LANG', 'LANGUAGE', 'TZ', 'TERM', 'SHELL',
  'CI',
];
const DOS_ADAPTADORES = ambienteDosAdaptadores();
const PADRAO = new Set([...AMBIENTE_PADRAO, ...DOS_ADAPTADORES.permitidas]);

function ehDoPadrao(nome) {
  const n = nome.toUpperCase();
  return PADRAO.has(n) || n.startsWith('LC_');
}

/**
 * Monta o ambiente do processo filho. Por padrão só passa a lista permitida mais os nomes declarados em
 * "extras" (nomes, nunca valores). Com herdar, passa tudo. Devolve também a descrição para o relatório.
 */
export function montarAmbiente({ herdar = false, extras = [], definidas = {} } = {}) {
  const fonte = process.env;
  const env = {};
  const extrasMaiusculos = new Set(extras.map((e) => e.toUpperCase()));
  for (const [nome, valor] of Object.entries(fonte)) {
    if (herdar || ehDoPadrao(nome)) {
      env[nome] = valor;
    } else if (extrasMaiusculos.has(nome.toUpperCase())) {
      env[nome] = valor;
    }
  }
  // Ajustes pedidos pelos adaptadores. Por exemplo, sem remover NODE_TEST_CONTEXT um "node --test"
  // aninhado se confunde com o executor de testes que chamou o motor.
  for (const nome of DOS_ADAPTADORES.removidas) delete env[nome];
  Object.assign(env, DOS_ADAPTADORES.definidas);
  // Variáveis que o próprio motor define para o comando (por exemplo, o caminho do relatório que o agente do ciclo recebe).
  Object.assign(env, definidas);
  return {
    env,
    descricao: {
      modo: herdar ? 'herdado' : 'filtrado',
      repassadosAlemDoPadrao: herdar ? [] : [...new Set(extras.filter((e) => !ehDoPadrao(e)))].sort(),
    },
  };
}

function encerrarArvore(filho) {
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(filho.pid), '/T', '/F'], { windowsHide: true });
    } else {
      process.kill(-filho.pid, 'SIGKILL');
    }
  } catch {
    try {
      filho.kill('SIGKILL');
    } catch {
      // processo já terminou
    }
  }
}

function pareceComandoInexistente(codigo, saida) {
  if (codigo === 127 || codigo === 9009) return true;
  return codigo === 1 && /is not recognized|reconhecido como um comando/i.test(saida) && saida.length < 600;
}

/**
 * Executa um comando de shell com tempo limite. Nunca lança: falhas viram campos do resultado.
 * Esse é o único ponto em que o motor roda código do projeto.
 */
export function executar(comando, { cwd, tempoLimiteMs, ambiente, isolamento = null, entrada }) {
  return new Promise((resolver) => {
    // Com isolamento por contêiner, o comando roda dentro dele e a pasta de execução tem de estar na cópia montada.
    let alvo = null;
    if (isolamento) {
      try {
        alvo = planoDoConteiner(isolamento, comando, cwd, montarAmbiente(ambiente).env, { stdin: entrada !== undefined });
      } catch (e) {
        resolver({ comando, codigo: null, sinal: null, tempoEsgotado: false, naoExecutavel: false, erroDeExecucao: e.message, duracaoMs: 0, saida: '', truncada: false });
        return;
      }
    }
    const inicio = Date.now();
    const pedacos = [];
    let tamanho = 0;
    let truncada = false;
    let tempoEsgotado = false;
    let resolvido = false;
    let filho;

    const concluir = (parcial) => {
      if (resolvido) return;
      resolvido = true;
      clearTimeout(timer);
      alvo?.concluido();
      const saida = Buffer.concat(pedacos).toString('utf8');
      const r = {
        comando,
        codigo: null,
        sinal: null,
        tempoEsgotado,
        naoExecutavel: false,
        erroDeExecucao: null,
        duracaoMs: Date.now() - inicio,
        saida,
        truncada,
        ...parcial,
      };
      if (r.codigo !== null && pareceComandoInexistente(r.codigo, saida)) r.naoExecutavel = true;
      // Códigos do próprio motor de contêiner (não iniciou) ou de morte por limite de recurso não são resultado dos testes.
      const problema = alvo && !r.tempoEsgotado && r.codigo !== null ? alvo.interpretar(r) : null;
      if (problema) r.erroDeExecucao = problema;
      resolver(r);
    };

    const coletar = (buf) => {
      if (tamanho >= LIMITE_DE_SAIDA) {
        truncada = true;
        return;
      }
      pedacos.push(buf);
      tamanho += buf.length;
    };

    let timer;
    try {
      filho = alvo
        ? spawn(alvo.programa, alvo.args, {
            env: alvo.env,
            windowsHide: true,
            detached: process.platform !== 'win32',
            stdio: [entrada !== undefined ? 'pipe' : 'ignore', 'pipe', 'pipe'],
          })
        : spawn(comando, {
            cwd,
            shell: true,
            env: montarAmbiente(ambiente).env,
            windowsHide: true,
            detached: process.platform !== 'win32',
            stdio: [entrada !== undefined ? 'pipe' : 'ignore', 'pipe', 'pipe'],
          });
    } catch (e) {
      concluir({ erroDeExecucao: e.message });
      return;
    }

    // O gerador de testes recebe o JSON por stdin; os demais comandos não leem stdin.
    if (entrada !== undefined && filho.stdin) {
      filho.stdin.on('error', () => {});
      filho.stdin.end(entrada);
    }

    timer = setTimeout(() => {
      tempoEsgotado = true;
      // Encerrar só o cliente deixaria o contêiner vivo: ele é removido pelo nome.
      alvo?.encerrar();
      encerrarArvore(filho);
      // Se algum neto segurar os pipes abertos, não esperamos para sempre.
      setTimeout(() => concluir({ codigo: null }), 2000).unref();
    }, tempoLimiteMs);

    filho.stdout.on('data', coletar);
    filho.stderr.on('data', coletar);
    filho.on('error', (e) => concluir({ erroDeExecucao: e.message }));
    filho.on('close', (codigo, sinal) => concluir({ codigo, sinal }));
  });
}

/** Grava a saída completa de uma execução e devolve o registro para o relatório. */
export function criarRegistrador(dirSaida) {
  const dirExecucoes = path.join(dirSaida, 'execucoes');
  fs.rmSync(dirExecucoes, { recursive: true, force: true });
  fs.mkdirSync(dirExecucoes, { recursive: true });
  const registros = [];
  return {
    registros,
    registrar(tipo, r, extra = {}) {
      const numero = String(registros.length + 1).padStart(3, '0');
      const nomeArquivo = `${numero}-${tipo}.txt`;
      fs.writeFileSync(path.join(dirExecucoes, nomeArquivo), r.saida, 'utf8');
      const registro = {
        id: numero,
        tipo,
        comando: r.comando,
        codigoDeSaida: r.codigo,
        sinal: r.sinal,
        tempoEsgotado: r.tempoEsgotado,
        naoExecutavel: r.naoExecutavel,
        erroDeExecucao: r.erroDeExecucao,
        duracaoMs: r.duracaoMs,
        saidaTruncada: r.truncada,
        sha256DaSaida: sha256(r.saida),
        arquivoDeSaida: `execucoes/${nomeArquivo}`,
        ...extra,
      };
      registros.push(registro);
      return registro;
    },
  };
}
