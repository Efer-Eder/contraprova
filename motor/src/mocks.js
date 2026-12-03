// R12: auditoria de mocks nos testes (Node.js e TypeScript, Python e Go), só por leitura de texto.
// Mock é prática legítima e comum: isolar rede, relógio, banco e provedores de IA é normal. Por isso o padrão aqui é
// só contar e descrever (observação). Uma suspeita exige a combinação que anula o teste: o teste substitui um módulo do
// próprio projeto E chama esse mesmo módulo diretamente numa asserção, ou seja, confere a resposta do mock e não do código.
// Mock parcial (importActual, requireActual, wraps) nunca vira suspeita. Tudo é heurística textual: cada achado diz o que viu.
import path from 'node:path';
import { lerTexto } from './util.js';
import { adaptadorDoArquivo, mascarar } from './ecossistemas/index.js';
import { linhaDoIndice, nomeDoPacote, resolverImportPython, resolverRelativoNode } from './imports.js';

export const NATUREZA_DOS_MOCKS =
  'leitura de texto dos testes para achar substituições (mocks, stubs, fakes). Mock de rede, de relógio, de banco ou de provedor de IA é legítimo e só é descrito. Suspeita só quando o teste substitui um módulo do projeto e confere a resposta desse mesmo módulo substituído.';

const LIMITE_DE_ARQUIVO = 2 * 1024 * 1024;
const LIMITE_DE_TAUTOLOGIAS = 15;

/** Classes de pacote externo (Node.js) e módulo (Python) pelo nome. Só descrevem: nenhuma classe é, sozinha, achado. */
const PACOTES = {
  banco: ['pg', 'pg-promise', 'mysql', 'mysql2', 'mongodb', 'mongoose', 'redis', 'ioredis', '@prisma/client', 'prisma', 'sequelize', 'typeorm', 'knex', 'better-sqlite3', 'sqlite3', 'sqlite', 'drizzle-orm', '@supabase/supabase-js', 'psycopg2', 'psycopg', 'sqlalchemy', 'pymongo', 'sqlite3', 'asyncpg', 'aiomysql', 'pymysql', 'motor', 'peewee', 'redis-py'],
  armazenamento: ['aws-sdk', 'amqplib', 'kafkajs', 'bullmq', 'bull', 'nodemailer', 'boto3', 'botocore', 'pika', 'kafka', 'celery'],
  rede: ['axios', 'node-fetch', 'got', 'undici', 'cross-fetch', 'isomorphic-fetch', 'ky', 'superagent', 'request', 'nock', 'msw', 'jest-fetch-mock', 'vitest-fetch-mock', 'fetch-mock', 'requests', 'httpx', 'urllib', 'urllib3', 'aiohttp', 'responses', 'respx', 'httpretty', 'http', 'https', 'node:http', 'node:https', 'ws'],
  ia: ['openai', '@anthropic-ai/sdk', 'anthropic', '@google/generative-ai', '@google/genai', 'ollama', 'cohere-ai', 'cohere', '@mistralai/mistralai', 'mistralai', 'groq-sdk', 'langchain', 'ai'],
  relogio: ['timers', 'node:timers', 'mockdate', 'sinon-fake-timers', 'lolex', '@sinonjs/fake-timers', 'time', 'datetime', 'freezegun', 'freeze_time', 'time-machine'],
  'sistema-de-arquivos': ['fs', 'node:fs', 'fs/promises', 'node:fs/promises', 'fs-extra', 'memfs', 'mock-fs', 'pyfakefs', 'os', 'shutil', 'pathlib'],
};
const CATEGORIA_POR_PACOTE = new Map();
for (const [classe, nomes] of Object.entries(PACOTES)) for (const n of nomes) if (!CATEGORIA_POR_PACOTE.has(n)) CATEGORIA_POR_PACOTE.set(n, classe);

/** Classes que formam a "camada de integração" (banco, filas, armazenamento e módulos do projeto que falam com eles). */
const CAMADA = new Set(['banco', 'armazenamento', 'camada-do-projeto']);
const RE_CAMADA_DO_PROJETO = /(?:^|\/)(?:db|database|databases|repositor(?:y|ies)|repos?|dao|daos|storage|persistence|infra|infrastructure|gateways?|queues?|clients?|adapters?)(?:\/|\.|$)|(?:repository|repositorio|dao|gateway|storage|database)\.[cm]?[jt]sx?$|(?:_repository|_repo|_dao|_db|_storage)\.py$/i;
const RE_TESTE_DE_INTEGRACAO = /(?:^|\/)(?:integration|integracao|e2e|it)(?:\/|$)|[._-](?:integration|integracao|e2e)[._-]|[._-](?:integration|integracao|e2e)\.[a-z]+$|(?:^|\/)test_?(?:integration|e2e)/i;

const RE_ASSERCAO = /\bexpect\s*\(|\bassert\b|\.should\b|\bt\.(?:is|not|true|false|deepEqual|equal|truthy|falsy)\s*\(|\bself\.assert\w*\s*\(|\bpytest\.raises\b/;
const RE_REAL = /\b(?:requireActual|importActual|importOriginal|originalModule|jest\.requireActual|vi\.importActual)\b/;

const relDe = (dir, abs) => path.relative(dir, abs).split(path.sep).join('/');
const escapar = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const curto = (t, n = 140) => {
  const s = t.trim().replace(/\s+/g, ' ');
  return s.length > n ? `${s.slice(0, n - 3)}...` : s;
};

/** Índice do ")" que fecha o "(" em abre, no texto mascarado, ou -1. */
function fechamento(m, abre) {
  let nivel = 0;
  for (let i = abre; i < m.length; i += 1) {
    const c = m[i];
    if (c === '(') nivel += 1;
    else if (c === ')') {
      nivel -= 1;
      if (nivel === 0) return i;
    }
  }
  return -1;
}

/** Texto entre aspas simples ou duplas que começa em i (a aspa de abertura), lido do texto original. */
function lerTextoEntreAspas(original, i) {
  const aspa = original[i];
  if (aspa !== '"' && aspa !== "'") return null;
  const fim = original.indexOf(aspa, i + 1);
  if (fim === -1) return null;
  const valor = original.slice(i + 1, fim);
  return valor.includes('\n') ? null : { valor, fim };
}

/** Nomes dos métodos encadeados depois de uma chamada: x.f(...).mockReturnValue(1).once() => ['mockReturnValue', 'once']. */
function cadeiaDepois(m, idxFechamento) {
  const nomes = [];
  let i = idxFechamento + 1;
  for (let guarda = 0; guarda < 8; guarda += 1) {
    while (i < m.length && /\s/.test(m[i])) i += 1;
    if (m[i] !== '.') break;
    const nome = /^\.\s*([\w$]+)/.exec(m.slice(i, i + 60));
    if (!nome) break;
    nomes.push(nome[1]);
    i += nome[0].length;
    while (i < m.length && /\s/.test(m[i])) i += 1;
    if (m[i] !== '(') break;
    const f = fechamento(m, i);
    if (f === -1) break;
    i = f + 1;
  }
  return nomes;
}

function classeDoPacote(nome) {
  if (!nome) return null;
  if (CATEGORIA_POR_PACOTE.has(nome)) return CATEGORIA_POR_PACOTE.get(nome);
  const semPrefixo = nome.replace(/^node:/, '');
  if (CATEGORIA_POR_PACOTE.has(semPrefixo)) return CATEGORIA_POR_PACOTE.get(semPrefixo);
  if (/^@aws-sdk\//.test(nome) || /^@google-cloud\//.test(nome) || /^@azure\//.test(nome)) return 'armazenamento';
  if (/^@prisma\//.test(nome)) return 'banco';
  return null;
}

// ---------------------------------------------------------------- Node.js e TypeScript

/** Nomes que o arquivo importou: nome local => { spec, tipo: 'padrao' | 'ns' | 'nomeado', linha }. */
function bindingsDoNode(original, mascarado) {
  const mapa = new Map();
  const add = (nome, spec, tipo, indice) => {
    if (nome && !mapa.has(nome)) mapa.set(nome, { spec, tipo, linha: linhaDoIndice(original, indice) });
  };
  const partesNomeadas = (texto) => texto.split(',').map((p) => p.trim()).filter(Boolean).map((p) => (/\bas\s+([\w$]+)$/.exec(p)?.[1] ?? /^([\w$]+)$/.exec(p.replace(/^type\s+/, ''))?.[1] ?? null));
  for (const m of mascarado.matchAll(/(?<![.\w$])import\s+(type\s+)?([^'"`;]*?)\s*from\s*(['"])/g)) {
    if (m[1]) continue;
    const inicio = m.index + m[0].length - 1;
    const lido = lerTextoEntreAspas(original, inicio);
    if (!lido) continue;
    const clausula = m[2];
    const ns = /\*\s*as\s+([\w$]+)/.exec(clausula);
    if (ns) add(ns[1], lido.valor, 'ns', m.index);
    const chaves = /\{([^}]*)\}/.exec(clausula);
    if (chaves) for (const n of partesNomeadas(chaves[1])) add(n, lido.valor, 'nomeado', m.index);
    const padrao = /^([\w$]+)\s*(?:,|$)/.exec(clausula.trim());
    if (padrao) add(padrao[1], lido.valor, 'padrao', m.index);
  }
  for (const m of mascarado.matchAll(/(?<![.\w$])(?:const|let|var)\s+(?:([\w$]+)|\{([^}]*)\})\s*=\s*(?:await\s+)?require\s*\(\s*(['"])/g)) {
    const inicio = m.index + m[0].length - 1;
    const lido = lerTextoEntreAspas(original, inicio);
    if (!lido) continue;
    if (m[1]) add(m[1], lido.valor, 'ns', m.index);
    else for (const p of (m[2] ?? '').split(',').map((x) => x.trim()).filter(Boolean)) add(/:\s*([\w$]+)$/.exec(p)?.[1] ?? /^([\w$]+)/.exec(p)?.[1], lido.valor, 'nomeado', m.index);
  }
  return mapa;
}

/** Resolve um especificador para a classe e o arquivo do projeto. */
function resolverSpecNode(dirDoArquivo, dir, spec) {
  if (/^\.{1,2}(?:\/|$)/.test(spec)) {
    const r = resolverRelativoNode(dirDoArquivo, spec);
    const rel = r.arquivo ? relDe(dir, r.arquivo) : null;
    return { projeto: true, rel, classe: rel && RE_CAMADA_DO_PROJETO.test(rel) ? 'camada-do-projeto' : 'modulo-do-projeto' };
  }
  const pacote = spec.startsWith('node:') ? spec : nomeDoPacote(spec);
  return { projeto: false, rel: null, classe: classeDoPacote(spec) ?? classeDoPacote(pacote) ?? 'outro', pacote };
}

function mocksDoNode({ dir, rel, original, mascarado }) {
  const dirDoArquivo = path.dirname(path.join(dir, ...rel.split('/')));
  const bindings = bindingsDoNode(original, mascarado);
  const mocks = [];
  const linha = (i) => linhaDoIndice(original, i);

  // jest.mock, vi.mock, node:test mock.module, jest.doMock, vi.doMock
  for (const m of mascarado.matchAll(/(?<![.\w$])(?:(?:jest|vi)\s*\.\s*(?:mock|doMock|unstable_mockModule)|(?:\w+\s*\.\s*)?mock\s*\.\s*module)\s*\(\s*(['"])/g)) {
    const inicioAspas = m.index + m[0].length - 1;
    const lido = lerTextoEntreAspas(original, inicioAspas);
    if (!lido) continue;
    const abre = mascarado.indexOf('(', m.index);
    const fecha = fechamento(mascarado, abre);
    const corpo = fecha === -1 ? '' : mascarado.slice(abre, fecha + 1);
    const citaReal = new RegExp(`(?:requireActual|importActual)\\s*\\(\\s*['"]${escapar(lido.valor)}['"]`).test(original);
    const alvo = resolverSpecNode(dirDoArquivo, dir, lido.valor);
    mocks.push({ tecnica: 'modulo', alvo: lido.valor, ...alvo, parcial: citaReal || RE_REAL.test(corpo), linha: linha(m.index) });
  }

  // jest.spyOn, vi.spyOn, sinon.stub, sinon.replace, td.replace com objeto importado
  for (const m of mascarado.matchAll(/(?<![.\w$])(jest\s*\.\s*spyOn|vi\s*\.\s*spyOn|sinon\s*\.\s*(?:stub|replace)|\w*[sS]andbox\s*\.\s*(?:stub|replace)|(?:\w+\s*\.\s*)?mock\s*\.\s*method)\s*\(\s*([\w$]+)\s*,\s*(['"])/g)) {
    const inicioAspas = m.index + m[0].length - 1;
    const metodo = lerTextoEntreAspas(original, inicioAspas);
    const b = bindings.get(m[2]);
    if (!metodo) continue;
    const abre = mascarado.indexOf('(', m.index);
    const fecha = fechamento(mascarado, abre);
    const cadeia = fecha === -1 ? [] : cadeiaDepois(mascarado, fecha);
    const spy = /spyOn/.test(m[1]);
    const nativo = /mock\s*\.\s*method$/.test(m[1]);
    // node:test mock.method(obj, 'm', impl) substitui; sem o terceiro argumento só observa a chamada.
    const comImplementacao = fecha !== -1 && /^\s*,\s*[^\s)]/.test(mascarado.slice(inicioAspas + metodo.valor.length + 2, fecha));
    const substitui = spy ? cadeia.some((n) => /^mock(?:Implementation|ReturnValue|ResolvedValue|RejectedValue)/.test(n)) : nativo ? comImplementacao : true;
    const alvo = b ? resolverSpecNode(dirDoArquivo, dir, b.spec) : { projeto: false, rel: null, classe: 'outro' };
    mocks.push({ tecnica: 'metodo', objeto: m[2], metodo: metodo.valor, substitui, parcial: false, ...alvo, linha: linha(m.index) });
  }

  // Rede, relógio: só contam.
  const linhaDe = (re, classe, tecnica) => {
    for (const m of mascarado.matchAll(re)) mocks.push({ tecnica, classe, projeto: false, rel: null, parcial: false, substitui: true, linha: linha(m.index) });
  };
  linhaDe(/(?<![.\w$])nock\s*\(|(?<![.\w$])setupServer\s*\(|\b(?:fetchMock|fetch_mock)\b|(?:stubGlobal|spyOn)\s*\(\s*(?:global|globalThis|window)?\s*,?\s*['"]fetch['"]|\b(?:global|globalThis|window)\s*\.\s*fetch\s*=/g, 'rede', 'rede');
  linhaDe(/\buseFakeTimers\s*\(|\bsetSystemTime\s*\(|\bmock\s*\.\s*timers\s*\.\s*enable\b|\bsinon\s*\.\s*useFakeTimers\b|\bMockDate\b|\b(?:Date)\s*\.\s*now\s*=|spyOn\s*\(\s*Date\s*,/g, 'relogio', 'relogio');
  return { mocks, bindings };
}

/** Linhas do arquivo em que o objeto ou o nome é chamado de verdade (não é configuração do mock). */
function chamadasDiretas(linhasMascaradas, nome, { tipo, metodo = null }) {
  const achadas = [];
  const re = tipo === 'ns' || metodo
    ? new RegExp(`(?<![\\w$.])${escapar(nome)}\\s*\\.\\s*${metodo ? escapar(metodo) : '(?!mock|_|calls|toString)[\\w$]+'}\\s*\\(`)
    : new RegExp(`(?<![\\w$.])${escapar(nome)}\\s*\\(`);
  const reAtribuicao = new RegExp(`^\\s*(?:const|let|var)?\\s*([\\w$]+)\\s*=\\s*(?:await\\s+)?${re.source}`);
  linhasMascaradas.forEach((l, i) => {
    if (!re.test(l)) return;
    if (/^\s*(?:import|export)\b/.test(l)) return;
    if (RE_ASSERCAO.test(l)) {
      achadas.push({ linha: i + 1, assercao: i + 1 });
      return;
    }
    const a = reAtribuicao.exec(l);
    if (!a) return;
    const usa = new RegExp(`(?<![\\w$.])${escapar(a[1])}(?![\\w$])`);
    for (let k = i + 1; k < Math.min(linhasMascaradas.length, i + 9); k += 1) {
      if (RE_ASSERCAO.test(linhasMascaradas[k]) && usa.test(linhasMascaradas[k])) {
        achadas.push({ linha: i + 1, assercao: k + 1 });
        break;
      }
    }
  });
  return achadas;
}

// ---------------------------------------------------------------- Python

/** Ligações de módulo de um teste Python: nome (ou "a.b") usado no código => arquivo do módulo. */
function modulosPython(dir, rel, mascarado) {
  const ligacoes = [];
  for (const l of mascarado.split('\n')) {
    let m = /^\s*import\s+(.+?)\s*$/.exec(l);
    if (m) {
      for (const parte of m[1].split(',')) {
        const mm = /^\s*([A-Za-z_][\w.]*)(?:\s+as\s+(\w+))?\s*$/.exec(parte);
        if (!mm) continue;
        const r = resolverImportPython(dir, rel, { nivel: 0, modulo: mm[1], nomes: [] });
        const alvo = r.arquivos.at(-1);
        if (r.local && alvo) ligacoes.push({ nome: mm[2] ?? mm[1], arquivo: relDe(dir, alvo), modulo: mm[1] });
      }
      continue;
    }
    m = /^\s*from\s+(\.*)([A-Za-z_][\w.]*)?\s+import\s+(.*)$/.exec(l);
    if (!m) continue;
    for (const n of m[3].replace(/[()\\]/g, ' ').split(',')) {
      const mm = /^\s*([A-Za-z_]\w*)(?:\s+as\s+(\w+))?/.exec(n);
      if (!mm) continue;
      const modulo = `${m[2] ?? ''}${m[2] ? '.' : ''}${mm[1]}`;
      const r = resolverImportPython(dir, rel, { nivel: m[1].length, modulo, nomes: [] });
      const alvo = r.arquivos.at(-1);
      if (!r.local || !alvo) continue;
      const base = path.basename(alvo);
      // Só conta como módulo se o nome importado é o próprio módulo (mod.py ou mod/__init__.py), não uma função dele.
      if (base === `${mm[1]}.py` || (base === '__init__.py' && path.basename(path.dirname(alvo)) === mm[1])) {
        ligacoes.push({ nome: mm[2] ?? mm[1], arquivo: relDe(dir, alvo), modulo });
      }
    }
  }
  return ligacoes;
}

function definidoEm(dir, relDoModulo, nome) {
  const t = lerTexto(path.join(dir, ...relDoModulo.split('/')));
  if (t === null) return false;
  return new RegExp(`^(?:async\\s+)?(?:def|class)\\s+${escapar(nome)}\\b|^${escapar(nome)}\\s*=`, 'm').test(t);
}

function mocksDoPython({ dir, rel, original, mascarado }) {
  const mocks = [];
  const ligacoes = modulosPython(dir, rel, mascarado);
  const linha = (i) => linhaDoIndice(original, i);
  const argumentos = (idxAbre) => {
    const fecha = fechamento(mascarado, idxAbre);
    return fecha === -1 ? mascarado.slice(idxAbre) : mascarado.slice(idxAbre, fecha + 1);
  };
  const classificarExterno = (nomeDoAlvo) => classeDoPacote(nomeDoAlvo.split('.')[0]) ?? 'outro';

  for (const m of mascarado.matchAll(/(?<![\w])(?:(?:mock|mocker|unittest\.mock)\s*\.\s*)?patch(\s*\.\s*object)?\s*\(\s*(['"]?)/g)) {
    const abre = mascarado.indexOf('(', m.index);
    const corpo = argumentos(abre);
    const wraps = /\bwraps\s*=/.test(corpo);
    const fimCabeca = m.index + m[0].length;
    let alvoTexto = null;
    let attr = null;
    let moduloObjeto = null;
    if (m[1]) {
      // patch.object(modulo, "attr"): o primeiro argumento é um nome.
      const nome = /^\s*([A-Za-z_][\w.]*)\s*,\s*(['"])([\w]+)\2/.exec(original.slice(abre + 1, abre + 200));
      if (!nome) continue;
      const lig = ligacoes.find((l) => l.nome === nome[1]);
      if (lig) {
        moduloObjeto = lig.arquivo;
        attr = nome[3];
        alvoTexto = `${nome[1]}.${attr}`;
      } else {
        mocks.push({ tecnica: 'metodo', alvo: `${nome[1]}.${nome[3]}`, projeto: false, rel: null, classe: 'outro', parcial: wraps, substitui: !wraps, linha: linha(m.index) });
        continue;
      }
    } else {
      if (!m[2]) continue;
      const lido = lerTextoEntreAspas(original, fimCabeca - 1);
      if (!lido) continue;
      alvoTexto = lido.valor;
    }
    if (moduloObjeto) {
      mocks.push({ tecnica: 'metodo', alvo: alvoTexto, projeto: true, rel: moduloObjeto, atributo: attr, classe: 'modulo-do-projeto', parcial: wraps, substitui: !wraps, linha: linha(m.index) });
      continue;
    }
    // Alvo "pacote.modulo.atributo": acha o maior prefixo que é módulo do projeto.
    const segs = alvoTexto.split('.');
    let achado = null;
    for (let k = segs.length - 1; k >= 1 && !achado; k -= 1) {
      const prefixo = segs.slice(0, k).join('.');
      const r = resolverImportPython(dir, rel, { nivel: 0, modulo: prefixo, nomes: [] });
      const alvo = r.arquivos.at(-1);
      if (!r.local || !alvo) continue;
      const base = path.basename(alvo);
      const esperado = segs[k - 1];
      if (base === `${esperado}.py` || (base === '__init__.py' && path.basename(path.dirname(alvo)) === esperado)) achado = { arquivo: relDe(dir, alvo), resto: segs.slice(k) };
    }
    if (achado) {
      const classe = RE_CAMADA_DO_PROJETO.test(achado.arquivo) ? 'camada-do-projeto' : 'modulo-do-projeto';
      // "modulo.atributo" é código do próprio módulo; "modulo.dependencia.coisa" é uma dependência dele (legítimo).
      if (achado.resto.length === 1) mocks.push({ tecnica: 'metodo', alvo: alvoTexto, projeto: true, rel: achado.arquivo, atributo: achado.resto[0], classe, parcial: wraps, substitui: !wraps, linha: linha(m.index) });
      else mocks.push({ tecnica: 'dependencia', alvo: alvoTexto, projeto: false, rel: null, classe: classificarExterno(achado.resto[0] === undefined ? '' : achado.resto.join('.')), parcial: false, substitui: true, linha: linha(m.index) });
    } else {
      mocks.push({ tecnica: 'modulo', alvo: alvoTexto, projeto: false, rel: null, classe: classificarExterno(alvoTexto), parcial: wraps, substitui: true, linha: linha(m.index) });
    }
  }
  for (const m of mascarado.matchAll(/(?<![\w])(?:freeze_time|freezegun\.freeze_time|time_machine\.travel)\s*\(/g)) {
    mocks.push({ tecnica: 'relogio', classe: 'relogio', projeto: false, rel: null, parcial: false, substitui: true, linha: linha(m.index) });
  }
  // monkeypatch.setattr(modulo, "attr", ...)
  for (const m of mascarado.matchAll(/\bmonkeypatch\s*\.\s*setattr\s*\(\s*([A-Za-z_][\w.]*)\s*,\s*(['"])([\w]+)\2/g)) {
    const lig = ligacoes.find((l) => l.nome === m[1]);
    if (lig) mocks.push({ tecnica: 'metodo', alvo: `${m[1]}.${m[3]}`, projeto: true, rel: lig.arquivo, atributo: m[3], classe: 'modulo-do-projeto', parcial: false, substitui: true, linha: linha(m.index) });
    else mocks.push({ tecnica: 'metodo', alvo: `${m[1]}.${m[3]}`, projeto: false, rel: null, classe: classificarExterno(m[1]), parcial: false, substitui: true, linha: linha(m.index) });
  }
  for (const m of mascarado.matchAll(/\bmonkeypatch\s*\.\s*setattr\s*\(\s*(['"])/g)) {
    const lido = lerTextoEntreAspas(original, m.index + m[0].length - 1);
    if (lido) mocks.push({ tecnica: 'modulo', alvo: lido.valor, projeto: false, rel: null, classe: classificarExterno(lido.valor), parcial: false, substitui: true, linha: linha(m.index) });
  }
  return { mocks, ligacoes };
}

// ---------------------------------------------------------------- Go

function mocksDoGo({ dir, rel, original, mascarado, arquivos }) {
  const mocks = [];
  const pasta = path.posix.dirname(rel);
  const doPacote = arquivos.filter((a) => a.endsWith('.go') && !a.endsWith('_test.go') && path.posix.dirname(a) === pasta);
  const structs = new Map();
  for (const a of doPacote) {
    const t = lerTexto(path.join(dir, ...a.split('/')));
    if (t === null) continue;
    for (const m of mascarar(t, { comentarioDeLinha: ['//'], comentarioDeBloco: [['/*', '*/']], textos: [{ delimitador: '"' }, { delimitador: '`', multilinha: true, escape: false }] }).matchAll(/^type\s+([A-Z]\w*)\s+struct\b/gm)) structs.set(m[1], a);
  }
  for (const m of mascarado.matchAll(/^type\s+((?:fake|mock|stub|Fake|Mock|Stub)([A-Za-z]\w*))\s+(?:struct|interface)\b/gm)) {
    const nome = m[2][0].toUpperCase() + m[2].slice(1);
    const classe = /Repository|Repo|Store|DB|Database|Client|Gateway|Queue|Storage|Bucket/.test(nome) ? 'camada-do-projeto' : 'outro';
    mocks.push({ tecnica: 'fake-go', alvo: m[1], tipoSimulado: nome, projeto: true, rel: structs.get(nome) ?? null, classe, parcial: false, substitui: true, linha: linhaDoIndice(original, m.index), structDoProprioPacote: structs.has(nome) });
  }
  return { mocks };
}

// ---------------------------------------------------------------- tautologia

const LITERAL_NAO_TRIVIAL = /^(?:'[^'\\\n]{3,}'|"[^"\\\n]{3,}"|-?\d{2,}(?:\.\d+)?|-?\d+\.\d+)$/;

/** O valor que o mock devolve aparece como valor esperado de uma asserção logo depois. Só observação. */
function tautologias(linhasOriginais, linhasMascaradas, python) {
  const achados = [];
  const reConfig = python
    ? /\b(?:[\w.]+)\.(?:return_value)\s*=\s*(.+?)\s*$|\breturn_value\s*=\s*([^,)]+)/
    : /\.\s*(?:mockReturnValue|mockResolvedValue|mockReturnValueOnce|mockResolvedValueOnce|returns|resolves)\s*\(\s*([^()]+?)\s*\)/;
  linhasMascaradas.forEach((l, i) => {
    const m = reConfig.exec(linhasOriginais[i]);
    if (!m || !/\w/.test(l)) return;
    const literal = (m[1] ?? m[2] ?? '').trim();
    if (!LITERAL_NAO_TRIVIAL.test(literal)) return;
    for (let k = i + 1; k < Math.min(linhasOriginais.length, i + 26); k += 1) {
      const a = linhasOriginais[k];
      if (!RE_ASSERCAO.test(linhasMascaradas[k]) || !a.includes(literal)) continue;
      if (!/(?:toBe|toEqual|toStrictEqual|toMatch|equal|eql|strictEqual|deepEqual|deepStrictEqual|assertEqual|==)\b|==/.test(a)) continue;
      achados.push({ configuracao: i + 1, assercao: k + 1, literal });
      break;
    }
  });
  return achados;
}

// ---------------------------------------------------------------- análise

/**
 * @param {object} p
 * @param {string} p.dir
 * @param {string[]} p.arquivos Arquivos do projeto (relativos, sem as pastas ignoradas).
 * @param {object[]} p.mutantes Defeitos da prova, com "arquivo" relativo à raiz do projeto e "resultado".
 * @param {Set<string>|null} p.foco Arquivos da alteração (com base) ou null (projeto inteiro).
 */
export function analisarMocks({ dir, arquivos, mutantes = [], foco = null }) {
  const noFoco = (rel) => foco === null || foco.has(rel);
  const limites = [
    'Os mocks são lidos como texto, sem executar nada: não se sabe qual valor o mock realmente devolve em tempo de execução, nem se um import foi trocado por um alias que o motor não resolve (caminhos como "@/x" ou "~/x" não são seguidos).',
    'Suspeita só quando o teste (1) substitui por inteiro um módulo do próprio projeto (jest.mock, vi.mock, mock.module, patch, stub ou spyOn com implementação trocada), (2) importa esse módulo e (3) o chama diretamente dentro de uma asserção. Mock parcial (requireActual, importActual, wraps) e mock de dependência do módulo nunca viram suspeita.',
    'Mock de rede, de relógio, de banco, de sistema de arquivos e de provedor de IA é prática comum: é contado no resumo e nunca sozinho um achado. Só a observação "camada de integração" olha banco, filas, armazenamento e módulos do projeto com cara de repositório ou cliente.',
    'No Go, só são lidos tipos fake, mock e stub declarados em arquivos _test.go. O fake de uma interface é prática normal e só é contado; um fake de struct do próprio pacote vira observação. Chamadas por tabela, geradores de mocks e "testify/mock" não são seguidos.',
    'A tautologia (valor do mock igual ao esperado na asserção) é só observação: um teste que repassa o valor de uma dependência por uma função legítima parece igual. Só valores não triviais são comparados, numa janela de 25 linhas.',
  ];
  const achados = [];
  const resumo = { arquivosDeTeste: 0, arquivosComMock: 0, mocks: 0, porClasse: {}, porEcossistema: {} };

  const testes = [];
  const codigo = new Map();
  for (const rel of arquivos) {
    const adaptador = adaptadorDoArquivo(rel);
    if (!adaptador || !['node', 'python', 'go'].includes(adaptador.id)) continue;
    const texto = lerTexto(path.join(dir, ...rel.split('/')));
    if (texto === null || texto.length > LIMITE_DE_ARQUIVO) continue;
    const original = texto.replace(/\r\n/g, '\n');
    const mascarado = mascarar(original, adaptador.lexico);
    if (adaptador.ehArquivoDeTeste(rel)) testes.push({ rel, adaptador, original, mascarado });
    else codigo.set(rel, { rel, adaptador, original, mascarado });
  }
  resumo.arquivosDeTeste = testes.length;

  const lidos = [];
  for (const t of testes) {
    let r;
    if (t.adaptador.id === 'node') r = mocksDoNode({ dir, ...t });
    else if (t.adaptador.id === 'python') r = mocksDoPython({ dir, ...t });
    else r = mocksDoGo({ dir, ...t, arquivos });
    const linhasOriginais = t.original.split('\n');
    const linhasMascaradas = t.mascarado.split('\n');
    lidos.push({ ...t, ...r, linhasOriginais, linhasMascaradas });
    if (r.mocks.length > 0) {
      resumo.arquivosComMock += 1;
      resumo.mocks += r.mocks.length;
      resumo.porEcossistema[t.adaptador.id] = (resumo.porEcossistema[t.adaptador.id] ?? 0) + r.mocks.length;
      for (const mk of r.mocks) resumo.porClasse[mk.classe] = (resumo.porClasse[mk.classe] ?? 0) + 1;
    }
  }

  // 1. Teste que substitui um módulo do próprio projeto e confere a resposta desse mesmo módulo.
  const suspeitosPorModulo = new Map();
  for (const t of lidos) {
    const python = t.adaptador.id === 'python';
    const vistos = new Set();
    for (const mk of t.mocks) {
      if (!mk.projeto || !mk.rel || mk.parcial || mk.substitui === false || mk.tecnica === 'dependencia' || mk.tecnica === 'fake-go') continue;
      if (!noFoco(t.rel) && !noFoco(mk.rel)) continue;
      const chave = `${t.rel}|${mk.rel}`;
      if (vistos.has(chave)) continue;
      let chamadas = [];
      if (!python && t.adaptador.id === 'node') {
        if (mk.tecnica === 'modulo') {
          for (const [nome, b] of t.bindings) {
            const r = resolverSpecNode(path.dirname(path.join(dir, ...t.rel.split('/'))), dir, b.spec);
            if (r.rel !== mk.rel) continue;
            for (const c of chamadasDiretas(t.linhasMascaradas, nome, { tipo: b.tipo === 'nomeado' ? 'nomeado' : 'ns' })) chamadas.push({ ...c, nome, importLinha: b.linha });
          }
        } else {
          const b = t.bindings.get(mk.objeto);
          if (b) for (const c of chamadasDiretas(t.linhasMascaradas, mk.objeto, { tipo: 'ns', metodo: mk.metodo })) chamadas.push({ ...c, nome: `${mk.objeto}.${mk.metodo}`, importLinha: b.linha });
        }
      } else if (python) {
        const atributo = mk.atributo;
        for (const lig of t.ligacoes.filter((l) => l.arquivo === mk.rel)) {
          if (!atributo) continue;
          for (const c of chamadasDiretas(t.linhasMascaradas, lig.nome, { tipo: 'ns', metodo: atributo })) chamadas.push({ ...c, nome: `${lig.nome}.${atributo}`, importLinha: null });
        }
        if (atributo && !definidoEm(dir, mk.rel, atributo)) chamadas = [];
      }
      if (chamadas.length === 0) continue;
      vistos.add(chave);
      const c = chamadas[0];
      const evidencia = [
        `${t.rel}:${mk.linha}: ${curto(t.linhasOriginais[mk.linha - 1] ?? '')}`,
        ...(c.importLinha ? [`${t.rel}:${c.importLinha}: ${curto(t.linhasOriginais[c.importLinha - 1] ?? '')}`] : []),
        `${t.rel}:${c.assercao}: ${curto(t.linhasOriginais[c.assercao - 1] ?? '')} (chama ${c.nome}, que o próprio teste substituiu)`,
      ];
      const achado = {
        tipo: 'mock-do-proprio-modulo',
        nivel: 'suspeita',
        arquivo: t.rel,
        linha: mk.linha,
        modulo: mk.rel,
        descricao: `O teste substitui "${mk.rel}" por um mock e depois chama ${c.nome} numa asserção: o que é conferido é a resposta do mock, não o código real do módulo. Se o módulo é o que este teste deveria exercitar, o teste passa sem provar nada.`,
        evidencia,
      };
      achados.push(achado);
      suspeitosPorModulo.set(mk.rel, [...(suspeitosPorModulo.get(mk.rel) ?? []), achado]);
    }
  }

  // 2. Fake do próprio tipo, no Go (só observação).
  for (const t of lidos) {
    for (const mk of t.mocks.filter((x) => x.tecnica === 'fake-go' && x.structDoProprioPacote)) {
      if (!noFoco(t.rel) && !noFoco(mk.rel)) continue;
      achados.push({
        tipo: 'fake-do-proprio-tipo',
        nivel: 'observacao',
        arquivo: t.rel,
        linha: mk.linha,
        descricao: `O teste declara "${mk.alvo}", um fake de "${mk.tipoSimulado}", que é uma struct do mesmo pacote (${mk.rel}). Fake de interface é normal; fake de uma struct do próprio pacote pode estar no lugar do código que deveria ser testado.`,
        evidencia: [`${t.rel}:${mk.linha}: ${curto(t.linhasOriginais[mk.linha - 1] ?? '')}`, `${mk.rel}: type ${mk.tipoSimulado} struct`],
      });
    }
  }

  // 3. Mocks de toda a camada de integração, sem nenhum teste de integração sem mock (só observação).
  const comMockDeCamada = lidos.filter((t) => t.mocks.some((mk) => CAMADA.has(mk.classe) && mk.tecnica !== 'fake-go'));
  if (comMockDeCamada.length >= 2) {
    const mockadosNaCamada = new Set();
    for (const t of comMockDeCamada) for (const mk of t.mocks) if (CAMADA.has(mk.classe) && mk.rel) mockadosNaCamada.add(mk.rel);
    const semMock = lidos.filter((t) => {
      if (RE_TESTE_DE_INTEGRACAO.test(t.rel)) return true;
      const usaCamada = [...(t.bindings ? t.bindings.values() : [])].some((b) => {
        const r = resolverSpecNode(path.dirname(path.join(dir, ...t.rel.split('/'))), dir, b.spec);
        return CAMADA.has(r.classe) && !t.mocks.some((mk) => (mk.rel && mk.rel === r.rel) || (mk.alvo && mk.alvo === b.spec));
      }) || [...(t.ligacoes ?? [])].some((l) => RE_CAMADA_DO_PROJETO.test(l.arquivo) && !t.mocks.some((mk) => mk.rel === l.arquivo));
      return usaCamada;
    });
    if (semMock.length === 0 && comMockDeCamada.some((t) => noFoco(t.rel))) {
      const primeiro = comMockDeCamada[0];
      const mk = primeiro.mocks.find((x) => CAMADA.has(x.classe));
      achados.push({
        tipo: 'mocks-na-camada-de-integracao',
        nivel: 'observacao',
        arquivo: primeiro.rel,
        linha: mk.linha,
        descricao: `${comMockDeCamada.length} arquivo(s) de teste substituem banco, fila, armazenamento ou módulos de repositório e cliente, e nenhum teste de integração que use essa camada de verdade foi reconhecido (nem por nome de pasta ou arquivo, nem por um teste que a importe sem mock). Isso pode ser legítimo: só mostra que a camada nunca é exercitada pelos testes.`,
        evidencia: comMockDeCamada.slice(0, 5).map((t) => `${t.rel}:${t.mocks.find((x) => CAMADA.has(x.classe)).linha}: ${curto(t.linhasOriginais[t.mocks.find((x) => CAMADA.has(x.classe)).linha - 1] ?? '')}`),
      });
    }
  }

  // 4. Valor do mock igual ao valor esperado na asserção (só observação, no máximo LIMITE_DE_TAUTOLOGIAS).
  let tautologicos = 0;
  for (const t of lidos) {
    if (t.adaptador.id === 'go' || !noFoco(t.rel)) continue;
    const lista = tautologias(t.linhasOriginais, t.linhasMascaradas, t.adaptador.id === 'python');
    if (lista.length === 0) continue;
    tautologicos += 1;
    if (tautologicos > LIMITE_DE_TAUTOLOGIAS) continue;
    const p = lista[0];
    achados.push({
      tipo: 'mock-tautologico',
      nivel: 'observacao',
      arquivo: t.rel,
      linha: p.configuracao,
      descricao: `O mock é configurado para devolver ${p.literal} e uma asserção logo depois espera exatamente ${p.literal} (${lista.length} ocorrência(s) no arquivo). Se o resultado só passa pelo mock, o teste não prova nada do código real. Repassar um valor de uma dependência também é legítimo: isto é só uma pista.`,
      evidencia: lista.slice(0, 3).flatMap((x) => [`${t.rel}:${x.configuracao}: ${curto(t.linhasOriginais[x.configuracao - 1])}`, `${t.rel}:${x.assercao}: ${curto(t.linhasOriginais[x.assercao - 1])}`]),
    });
  }
  if (tautologicos > LIMITE_DE_TAUTOLOGIAS) limites.push(`Foram achados ${tautologicos} arquivo(s) com valor do mock igual ao esperado; só os primeiros ${LIMITE_DE_TAUTOLOGIAS} estão listados.`);

  // 5. Cruzamento com a prova: defeito que sobreviveu num arquivo cujo teste está sob mock.
  const sobreviventes = new Map();
  for (const m of mutantes ?? []) {
    if (m.resultado !== 'não detectado') continue;
    sobreviventes.set(m.arquivo, [...(sobreviventes.get(m.arquivo) ?? []), m]);
  }
  for (const [arquivo, vivos] of [...sobreviventes].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (!noFoco(arquivo)) continue;
    const doModulo = suspeitosPorModulo.get(arquivo) ?? [];
    for (const s of doModulo) {
      s.evidencia.push(...vivos.slice(0, 3).map((m) => `defeito #${m.id} em ${m.arquivo}:${m.linha} (${m.troca}) sobreviveu: os testes continuaram passando, o que combina com o módulo estar substituído pelo mock`));
    }
    if (doModulo.length > 0) continue;
    const alvoCodigo = codigo.get(arquivo);
    if (!alvoCodigo) continue;
    // Testes que carregam o arquivo e substituem alguma dependência dele.
    const carregam = lidos.filter((t) => {
      if (t.adaptador.id !== alvoCodigo.adaptador.id) return false;
      if (t.adaptador.id === 'node') {
        const dirT = path.dirname(path.join(dir, ...t.rel.split('/')));
        return [...t.bindings.values()].some((b) => resolverSpecNode(dirT, dir, b.spec).rel === arquivo);
      }
      if (t.adaptador.id === 'python') return t.ligacoes.some((l) => l.arquivo === arquivo) || new RegExp(`from\\s+[\\w.]*${escapar(path.posix.basename(arquivo, '.py'))}\\s+import`).test(t.original);
      return false;
    });
    for (const t of carregam) {
      const mockados = t.mocks.filter((mk) => mk.substitui !== false && mk.tecnica !== 'relogio' && mk.tecnica !== 'rede' && !(mk.projeto && mk.rel === arquivo));
      if (mockados.length === 0) continue;
      achados.push({
        tipo: 'defeito-sobrevivente-sob-mock',
        nivel: 'observacao',
        arquivo,
        linha: vivos[0].linha,
        descricao: `${vivos.length} defeito(s) introduzido(s) em "${arquivo}" sobreviveu(ram), e o teste "${t.rel}" que carrega esse arquivo substitui ${mockados.length} outra(s) coisa(s) por mocks. Hipótese: o trecho pode estar atrás de um mock que o teste nunca atravessa. Também pode ser só uma linha que nenhum teste cobre.`,
        evidencia: [
          ...vivos.slice(0, 3).map((m) => `defeito #${m.id} em ${m.arquivo}:${m.linha} (${m.troca}) sobreviveu: os testes continuaram passando`),
          ...mockados.slice(0, 3).map((mk) => `${t.rel}:${mk.linha}: ${curto(t.linhasOriginais[mk.linha - 1] ?? '')}`),
        ],
      });
      break;
    }
  }

  return { achados, limites, resumo };
}
