// R7, nomes importados que não existem no pacote. Confere `import { a, b } from 'pkg'` contra o que o pacote instalado
// de fato exporta, descoberto pelo que está no disco (package.json, arquivos de tipos .d.ts e, sem tipos, o JavaScript
// do pacote), SEM executar código do pacote. Quando o que o pacote exporta não pode ser lido de forma completa
// (export =, export * de outro pacote, JavaScript empacotado, exports montados em tempo de execução), o motor não
// decide: vira observação. Só com --carregar-dependencias o motor carrega o pacote num processo filho e lista as chaves.
// Regra geral deste módulo: na dúvida, indecidível. Um nome só é apontado como inexistente se a leitura foi completa.
import fs from 'node:fs';
import path from 'node:path';
import { lerTexto } from './util.js';
import { mascarar } from './ecossistemas/index.js';
import nodeAdaptador from './ecossistemas/node.js';
import { ehArquivo, ehDiretorio, linhaDoIndice, nomeDoPacote } from './imports.js';

const LIMITE_DE_SEGUIDOS = 40;
const LIMITE_DE_PROFUNDIDADE = 8;
const TAMANHO_MAXIMO_DO_ARQUIVO = 3 * 1024 * 1024;
const LIMITE_DA_LISTA_NA_EVIDENCIA = 30;
export const LIMITE_DE_CARREGAMENTOS = 20;
const EXTENSOES_TS = new Set(['.ts', '.tsx', '.mts', '.cts']);
const NOMES_DE_TODO_OBJETO = new Set(['constructor', 'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable', 'toLocaleString', 'toString', 'valueOf', '__proto__', 'call', 'apply', 'bind', 'name', 'length', 'prototype']);
const VERSAO_QUE_NAO_E_DO_REGISTRO = /^(?:file|link|workspace|git|git\+\w+|https?|github|portal|patch):/;
const IDENT = '[A-Za-z_$][\\w$]*';

// ---------------------------------------------------------------------------------------------
// Leitura de um arquivo de exportações (ESM, tipos e CommonJS simples)

/** Parte de um texto mascarado a partir de "inicio" até o ";" de nível zero (ou null se não houver). */
function ateOFimDaDeclaracao(m, inicio) {
  let prof = 0;
  for (let i = inicio; i < Math.min(m.length, inicio + 20000); i += 1) {
    const c = m[i];
    if ('([{<'.includes(c)) prof += 1;
    else if (')]}>'.includes(c)) {
      if (c === '>' && m[i - 1] === '=') continue; // seta de função
      prof -= 1;
    } else if (c === ';' && prof <= 0) return m.slice(inicio, i);
  }
  return null;
}

/** Nomes do segundo e demais declaradores de "const a: X, b: Y;" (só os de nível zero). */
function nomesDosDemaisDeclaradores(trecho) {
  const nomes = [];
  let prof = 0;
  for (let i = 0; i < trecho.length; i += 1) {
    const c = trecho[i];
    if ('([{<'.includes(c)) prof += 1;
    else if (')]}>'.includes(c)) {
      if (c === '>' && trecho[i - 1] === '=') continue;
      prof -= 1;
    } else if (c === ',' && prof === 0) {
      const n = new RegExp(`^\\s*(${IDENT})\\s*[:=]`).exec(trecho.slice(i + 1));
      if (!n) return null;
      nomes.push(n[1]);
    }
  }
  return nomes;
}

/** Nomes de uma lista "{ a, b as c, type d, default as e }" (texto mascarado). Devolve null se algo não for reconhecido. */
function nomesDaLista(conteudo) {
  const nomes = [];
  for (const parte of conteudo.split(',')) {
    const p = parte.trim();
    if (p === '') continue;
    const sem = p.replace(/^type\s+(?=\S)/, '');
    const m = new RegExp(`^(?:(${IDENT})\\s+as\\s+)?(${IDENT})$`).exec(sem);
    if (!m) return null;
    nomes.push(m[2]);
  }
  return nomes;
}

/**
 * Lê as exportações de um arquivo. Devolve { nomes, relativos, indecidivel, estilo }:
 * "relativos" são os "export * from './x'" a seguir; "indecidivel" é o motivo pelo qual a lista não é completa (ou null).
 */
export function lerExportacoes(texto, { ehDts = false } = {}) {
  const m = mascarar(texto.replace(/\r\n/g, '\n'), nodeAdaptador.lexico);
  const original = texto.replace(/\r\n/g, '\n');
  const nomes = new Set();
  const relativos = [];
  let indecidivel = null;
  const marcar = (motivo) => {
    indecidivel ??= motivo;
  };
  let temEsm = false;
  let temCjs = false;

  for (const x of m.matchAll(/(?<![.\w$])export\b/g)) {
    const resto = m.slice(x.index + x[0].length);
    const r = (re) => re.exec(resto);
    temEsm = true;
    let k;
    if (/^\s*default\b/.test(resto)) nomes.add('default');
    else if (/^\s*=/.test(resto)) marcar('usa "export =" (o conteúdo é o próprio módulo)');
    else if (/^\s*as\s+namespace\b/.test(resto)) {
      // declaração UMD de variável global: não exporta nome nenhum
    } else if ((k = r(new RegExp(`^\\s+import\\s+(${IDENT})\\s*=`)))) nomes.add(k[1]);
    else if ((k = r(new RegExp(`^\\s+(?:declare\\s+)?(?:abstract\\s+)?(?:async\\s+)?(?:function\\s*\\*?|class|interface|type|enum|const\\s+enum|namespace|module)\\s+(${IDENT})`)))) nomes.add(k[1]);
    else if ((k = r(new RegExp(`^\\s+(?:declare\\s+)?(?:const|let|var)\\s+(${IDENT})`)))) {
      nomes.add(k[1]);
      const fim = ateOFimDaDeclaracao(m, x.index + x[0].length + k[0].length);
      const demais = fim === null ? null : nomesDosDemaisDeclaradores(fim);
      if (demais === null) marcar('declaração com vários nomes que não pôde ser lida');
      else for (const n of demais) nomes.add(n);
    } else if (/^\s+(?:declare\s+)?(?:const|let|var)\s*[{[]/.test(resto)) marcar('exportação por desestruturação');
    else if ((k = r(/^\s*(?:type\s+)?\{([^}]*)\}(?:\s*from\s*(['"]))?/))) {
      const lista = nomesDaLista(k[1]);
      if (lista === null) marcar('lista de exportação que não pôde ser lida');
      else for (const n of lista) nomes.add(n);
    } else if ((k = r(new RegExp(`^\\s*\\*\\s*as\\s+(${IDENT})\\s*from\\b`)))) nomes.add(k[1]);
    else if ((k = r(/^\s*\*\s*from\s*(['"])/))) {
      const inicio = x.index + x[0].length + k[0].length;
      const fim = original.indexOf(k[1], inicio);
      const spec = fim === -1 ? '' : original.slice(inicio, fim);
      if (/^\.{1,2}\//.test(spec) || spec === '.' || spec === '..') relativos.push(spec);
      else marcar(`reexporta tudo de outro módulo ("export * from '${spec.slice(0, 60)}'")`);
    } else marcar('declaração de exportação que o motor não reconhece');
  }

  if (!ehDts) {
    // CommonJS: só o que o motor sabe ler por inteiro.
    const proibidos = /(?<![.\w$])(?:Object\.assign\s*\(\s*(?:module\.)?exports|__exportStar|__export\b|__createBinding|__toCommonJS|__reExport)|(?<![.\w$])(?:module\.)?exports\s*\[|Object\.defineProperties\s*\(\s*(?:module\.)?exports/;
    const definicoes = (m.match(/Object\.defineProperty\s*\(\s*(?:module\.)?exports/g) ?? []).length;
    const soEsModule = (original.match(/Object\.defineProperty\s*\(\s*(?:module\.)?exports\s*,\s*(["'])__esModule\1/g) ?? []).length;
    if (proibidos.test(m) || definicoes > soEsModule) {
      temCjs = true;
      marcar('exports montados de forma dinâmica ou por helper de empacotador');
    }
    for (const x of m.matchAll(/(?<![.\w$])(?:module\.)?exports\.([A-Za-z_$][\w$]*)\s*=/g)) {
      nomes.add(x[1]);
      temCjs = true;
    }
    for (const x of m.matchAll(/(?<![.\w$])module\.exports\s*=(?!=)/g)) {
      temCjs = true;
      const depois = m.slice(x.index + x[0].length);
      const abre = /^\s*\{/.exec(depois);
      if (!abre) {
        marcar('module.exports recebe algo que não é um objeto literal');
        continue;
      }
      let prof = 0;
      let i = abre[0].length - 1;
      const inicio = i + 1;
      for (; i < depois.length; i += 1) {
        if ('([{'.includes(depois[i])) prof += 1;
        else if (')]}'.includes(depois[i])) {
          prof -= 1;
          if (prof === 0) break;
        }
      }
      if (prof !== 0) {
        marcar('module.exports com objeto literal que não fecha');
        continue;
      }
      const corpo = depois.slice(inicio, i);
      let nivel = 0;
      let atual = '';
      const entradas = [];
      for (const c of corpo) {
        if ('([{'.includes(c)) nivel += 1;
        else if (')]}'.includes(c)) nivel -= 1;
        if (c === ',' && nivel === 0) {
          entradas.push(atual);
          atual = '';
        } else atual += c;
      }
      entradas.push(atual);
      for (const e of entradas.map((t) => t.trim()).filter(Boolean)) {
        const n = new RegExp(`^(?:async\\s+|get\\s+|set\\s+|\\*\\s*)?(${IDENT})\\s*(?::|\\(|$)`).exec(e);
        if (!n) marcar('module.exports com chave que não é um nome simples (spread, computada ou texto)');
        else nomes.add(n[1]);
      }
    }
  }

  const estilo = temEsm && temCjs ? 'misto' : temEsm ? 'esm' : temCjs ? 'cjs' : 'nenhum';
  if (estilo === 'nenhum') marcar('o arquivo não tem nenhuma exportação reconhecível');
  return { nomes, relativos, indecidivel, estilo };
}

const EXTENSOES_DE_RESOLUCAO = ['', '.d.ts', '.d.mts', '.d.cts', '.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs', '.jsx'];
const TROCA_DE_EXTENSAO_DE_TIPOS = { '.js': '.d.ts', '.mjs': '.d.mts', '.cjs': '.d.cts' };

function resolverArquivoDeExportacao(base) {
  const sem = base.replace(/\.(?:js|mjs|cjs)$/, '');
  const candidatos = [base, ...(sem !== base ? [`${sem}.d.ts`, `${sem}.ts`, `${sem}.d.mts`, `${sem}.d.cts`] : [])];
  for (const e of EXTENSOES_DE_RESOLUCAO) candidatos.push(base + e);
  for (const e of EXTENSOES_DE_RESOLUCAO.slice(1)) candidatos.push(path.join(base, `index${e}`));
  return candidatos.find(ehArquivo) ?? null;
}

/**
 * Nomes exportados por um conjunto de arquivos de entrada (união), seguindo "export * from './x'" até um limite.
 * @returns {{ nomes: Set<string>, ok: boolean, motivo: string|null, arquivos: string[], estilos: Set<string> }}
 */
export function nomesDosArquivos(arquivos, { ehDts }) {
  const nomes = new Set();
  const estilos = new Set();
  const lidos = [];
  const visitados = new Set();
  let motivo = null;
  const fila = arquivos.map((a) => ({ abs: a, profundidade: 0 }));
  while (fila.length > 0 && motivo === null) {
    const { abs, profundidade } = fila.shift();
    if (visitados.has(abs)) continue;
    visitados.add(abs);
    if (visitados.size > LIMITE_DE_SEGUIDOS || profundidade > LIMITE_DE_PROFUNDIDADE) {
      motivo = 'a cadeia de "export *" passou do limite de arquivos seguidos';
      break;
    }
    let tamanho = 0;
    try {
      tamanho = fs.statSync(abs).size;
    } catch {
      motivo = 'um arquivo de entrada não pôde ser lido';
      break;
    }
    const texto = tamanho > TAMANHO_MAXIMO_DO_ARQUIVO ? null : lerTexto(abs);
    if (texto === null) {
      motivo = 'um arquivo de entrada é grande demais ou ilegível';
      break;
    }
    const e = lerExportacoes(texto, { ehDts: ehDts || /\.d\.[cm]?ts$/.test(abs) });
    lidos.push(abs);
    estilos.add(e.estilo);
    if (e.indecidivel) {
      motivo = `${path.basename(abs)}: ${e.indecidivel}`;
      break;
    }
    for (const n of e.nomes) nomes.add(n);
    for (const rel of e.relativos) {
      const alvo = resolverArquivoDeExportacao(path.resolve(path.dirname(abs), rel));
      if (!alvo) {
        motivo = `${path.basename(abs)}: "export * from '${rel}'" aponta para um arquivo que não foi achado`;
        break;
      }
      fila.push({ abs: alvo, profundidade: profundidade + 1 });
    }
  }
  return { nomes, ok: motivo === null && lidos.length > 0, motivo: motivo ?? (lidos.length === 0 ? 'nenhum arquivo de entrada' : null), arquivos: lidos, estilos };
}

// ---------------------------------------------------------------------------------------------
// Entradas do pacote (package.json: exports, main, module, types)

function folhasDeExports(valor, dentroDeTipos = false, saida = []) {
  if (typeof valor === 'string') saida.push({ alvo: valor, tipos: dentroDeTipos });
  else if (Array.isArray(valor)) for (const v of valor) folhasDeExports(v, dentroDeTipos, saida);
  else if (valor && typeof valor === 'object') for (const [k, v] of Object.entries(valor)) folhasDeExports(v, dentroDeTipos || k === 'types', saida);
  return saida;
}

function alvoDoSubcaminho(exportsCampo, chave) {
  let mapa = exportsCampo;
  if (typeof mapa === 'string' || Array.isArray(mapa) || (mapa && typeof mapa === 'object' && !Object.keys(mapa).some((k) => k.startsWith('.')))) mapa = { '.': mapa };
  if (!mapa || typeof mapa !== 'object') return undefined;
  if (Object.hasOwn(mapa, chave)) return mapa[chave];
  for (const [k, v] of Object.entries(mapa)) {
    const [pre, pos = ''] = k.split('*');
    if (!k.includes('*') || !chave.startsWith(pre) || !chave.endsWith(pos) || chave.length < pre.length + pos.length) continue;
    const miolo = chave.slice(pre.length, chave.length - pos.length);
    return JSON.parse(JSON.stringify(v ?? null), (_, x) => (typeof x === 'string' ? x.replaceAll('*', miolo) : x));
  }
  return undefined;
}

function pastaDoPacote(dirsDeNodeModules, nome) {
  for (const base of dirsDeNodeModules) {
    const abs = path.join(base, ...nome.split('/'));
    if (ehDiretorio(abs)) return abs;
  }
  return null;
}

function lerPackageJson(dirDoPacote) {
  try {
    const dados = JSON.parse(fs.readFileSync(path.join(dirDoPacote, 'package.json'), 'utf8'));
    return dados && typeof dados === 'object' ? dados : null;
  } catch {
    return null;
  }
}

/**
 * Os arquivos que definem o que "pacote/subcaminho" exporta: { js, dts, versao, semEntrada }.
 * "js" e "dts" são listas de caminhos absolutos. Sem nenhum arquivo de tipos próprio, tenta @types/<nome>.
 */
export function entradasDoPacote({ nome, subcaminho, nodeModules }) {
  const pasta = pastaDoPacote(nodeModules, nome);
  if (!pasta) return { js: [], dts: [], versao: null, semEntrada: 'pacote não instalado' };
  const pj = lerPackageJson(pasta);
  if (!pj) return { js: [], dts: [], versao: null, semEntrada: 'package.json do pacote ilegível' };
  const chave = subcaminho ? `./${subcaminho}` : '.';
  const js = [];
  const dts = [];
  const adicionar = (abs, tipos) => {
    const alvo = resolverArquivoDeExportacao(abs);
    if (!alvo) return;
    if (tipos || /\.d\.[cm]?ts$/.test(alvo)) dts.push(alvo);
    else js.push(alvo);
  };
  let semEntrada = null;
  if (pj.exports !== undefined && pj.exports !== null) {
    const alvo = alvoDoSubcaminho(pj.exports, chave);
    if (alvo === undefined) semEntrada = `o subcaminho "${chave}" não consta em "exports" do pacote`;
    else for (const f of folhasDeExports(alvo)) if (f.alvo.startsWith('./')) adicionar(path.join(pasta, f.alvo), f.tipos);
  } else if (chave === '.') {
    for (const campo of ['main', 'module']) if (typeof pj[campo] === 'string') adicionar(path.join(pasta, pj[campo]), false);
    if (js.length === 0) adicionar(path.join(pasta, 'index'), false);
  } else {
    adicionar(path.join(pasta, subcaminho), false);
  }
  if (semEntrada === null && chave === '.') for (const campo of ['types', 'typings']) if (typeof pj[campo] === 'string') adicionar(path.join(pasta, pj[campo]), true);
  if (semEntrada === null) {
    // Tipos ao lado do JavaScript (index.js e index.d.ts).
    for (const arq of js) {
      const ext = path.extname(arq);
      const par = TROCA_DE_EXTENSAO_DE_TIPOS[ext] ? arq.slice(0, -ext.length) + TROCA_DE_EXTENSAO_DE_TIPOS[ext] : null;
      if (par && ehArquivo(par) && !dts.includes(par)) dts.push(par);
    }
  }
  if (semEntrada === null && dts.length === 0) {
    const nomeDeTipos = nome.startsWith('@') ? nome.slice(1).replace('/', '__') : nome;
    const pastaTipos = pastaDoPacote(nodeModules, `@types/${nomeDeTipos}`);
    if (pastaTipos) {
      const alvo = chave === '.' ? resolverArquivoDeExportacao(path.join(pastaTipos, 'index')) : resolverArquivoDeExportacao(path.join(pastaTipos, subcaminho));
      if (alvo) dts.push(alvo);
    }
  }
  return { js: [...new Set(js)], dts: [...new Set(dts)], versao: typeof pj.version === 'string' ? pj.version : null, semEntrada };
}

/** Pastas node_modules do arquivo até a raiz do projeto (as que existem), da mais próxima para a mais distante. */
function pastasNodeModules(dir, relDoArquivo) {
  const saida = [];
  let atual = path.resolve(path.dirname(path.join(dir, ...relDoArquivo.split('/'))));
  const raiz = path.resolve(dir);
  for (;;) {
    const nm = path.join(atual, 'node_modules');
    if (ehDiretorio(nm)) saida.push(nm);
    if (atual === raiz) break;
    const pai = path.dirname(atual);
    if (pai === atual) break;
    atual = pai;
  }
  return saida;
}

// ---------------------------------------------------------------------------------------------
// Importações nomeadas de um arquivo

/** Todas as aparições do identificador "id" fora da declaração de import são "id." (uso como objeto)? */
function soUsadoComoObjeto(m, id) {
  const re = new RegExp(`(?<![\\w$.])${id.replace(/\$/g, '\\$')}(?![\\w$])`, 'g');
  let total = 0;
  let comoObjeto = 0;
  for (const x of m.matchAll(re)) {
    total += 1;
    if (/^\s*\.\s*[A-Za-z_$]/.test(m.slice(x.index + id.length))) comoObjeto += 1;
  }
  return total - 1 === comoObjeto; // uma aparição é a própria declaração do import
}

/**
 * Importações do arquivo que dizem nomes: { spec, linha, nomes: [{ nome, soTipo }], padrao: string|null, namespace: string|null, soTipo }.
 * Lê só "import ... from" e "export { ... } from" com aspas simples ou duplas. O resto (require, import() dinâmico) fica de fora.
 */
export function importacoesNomeadas(texto) {
  const original = texto.replace(/\r\n/g, '\n');
  const m = mascarar(original, nodeAdaptador.lexico);
  const achados = [];
  const regras = [
    { re: /(?<![.\w$])import\s+(type\s+)?([^'"`;]*?)\s*from\s*(['"])/g, exporta: false },
    { re: /(?<![.\w$])export\s+(type\s+)?(\{[^'"`;]*?\})\s*from\s*(['"])/g, exporta: true },
  ];
  for (const { re, exporta } of regras) {
    for (const x of m.matchAll(re)) {
      const inicio = x.index + x[0].length;
      const fim = original.indexOf(x[3], inicio);
      if (fim === -1) continue;
      const spec = original.slice(inicio, fim);
      if (spec === '' || spec.includes('\n')) continue;
      const soTipo = Boolean(x[1]);
      const clausula = x[2].trim();
      let padrao = null;
      let namespace = null;
      let lista = [];
      if (exporta) {
        lista = nomesDaListaDeImport(clausula.slice(1, -1));
      } else {
        const ns = new RegExp(`^(?:(${IDENT})\\s*,\\s*)?\\*\\s*as\\s+(${IDENT})$`).exec(clausula);
        const completo = new RegExp(`^(?:(${IDENT})\\s*,?\\s*)?(?:\\{([^}]*)\\})?$`).exec(clausula);
        if (ns) {
          padrao = ns[1] ?? null;
          namespace = ns[2];
        } else if (completo && clausula !== '') {
          padrao = completo[1] ?? null;
          lista = completo[2] === undefined ? [] : nomesDaListaDeImport(completo[2]);
        } else continue;
      }
      if (lista === null) continue;
      achados.push({
        spec,
        linha: linhaDoIndice(original, x.index),
        nomes: lista.map((n) => ({ nome: n.nome, soTipo: soTipo || n.soTipo })),
        padrao,
        namespace,
        soTipo,
        usoDoPadrao: padrao && !soTipo ? membrosChamados(m, padrao) : [],
        usoDoNamespace: namespace && !soTipo ? membrosChamados(m, namespace) : [],
      });
    }
  }
  return achados;
}

function nomesDaListaDeImport(conteudo) {
  const saida = [];
  for (const parte of conteudo.split(',')) {
    const p = parte.trim();
    if (p === '') continue;
    const m = new RegExp(`^(type\\s+)?(${IDENT})(?:\\s+as\\s+${IDENT})?$`).exec(p);
    if (!m) return null;
    if (m[2] === 'default') continue;
    saida.push({ nome: m[2], soTipo: Boolean(m[1]) });
  }
  return saida;
}

/** Membros chamados como "id.nome(", só se TODO uso de "id" no arquivo for "id.algo" (sem passar, atribuir ou sombrear). */
function membrosChamados(m, id) {
  if (!soUsadoComoObjeto(m, id)) return [];
  const nomes = new Set();
  const re = new RegExp(`(?<![\\w$.])${id.replace(/\$/g, '\\$')}\\s*\\.\\s*(${IDENT})\\s*\\(`, 'g');
  for (const x of m.matchAll(re)) nomes.add(x[1]);
  return [...nomes];
}

// ---------------------------------------------------------------------------------------------
// Decisão por pacote

const resumirLista = (nomes) => {
  const lista = [...nomes].sort();
  return `${lista.slice(0, LIMITE_DA_LISTA_NA_EVIDENCIA).join(', ')}${lista.length > LIMITE_DA_LISTA_NA_EVIDENCIA ? `, ... (${lista.length} no total)` : ''}`;
};

/**
 * Decide, para um pacote e um subcaminho, se cada nome pedido existe.
 * "importador" diz se o arquivo é TypeScript. Devolve { situacao: 'existe'|'inexistente'|'indecidivel', motivo?, consultados }.
 */
function decidirNome({ nome, soTipo, importadorTs, js, dts }) {
  if ((dts.ok && dts.nomes.has(nome)) || (js.ok && js.nomes.has(nome))) return { situacao: 'existe' };
  const semTipos = dts.motivo === 'nenhum arquivo de entrada';
  if (soTipo || importadorTs) {
    if (dts.ok) return { situacao: 'inexistente', fonte: 'tipos' };
    if (!soTipo && semTipos && js.ok) return { situacao: 'inexistente', fonte: 'código' };
    return { situacao: 'indecidivel', motivo: semTipos ? 'o pacote não traz tipos e o JavaScript dele não pôde ser lido por inteiro' : `os tipos do pacote não puderam ser lidos por inteiro (${dts.motivo})` };
  }
  // Importador JavaScript: precisa de leitura completa do JavaScript do pacote, e os tipos (se existem) não podem estar ilegíveis.
  if (!js.ok) return { situacao: 'indecidivel', motivo: `o JavaScript do pacote não pôde ser lido por inteiro (${js.motivo ?? 'sem motivo'})` };
  if (!semTipos && !dts.ok) return { situacao: 'indecidivel', motivo: `os tipos do pacote não puderam ser lidos por inteiro (${dts.motivo})` };
  return { situacao: 'inexistente', fonte: dts.ok ? 'código e tipos' : 'código' };
}

/**
 * Confere os nomes importados de pacotes declarados e instalados, sem executar nada.
 * @param {object} o
 * @param {string} o.dir Raiz do projeto.
 * @param {string[]} o.arquivos Arquivos do projeto (relativos, com "/").
 * @param {Set<string>|null} o.foco
 * @param {Map<string, { declarado: object|null }>} o.pacotesImportados Resultado de analisarNode.
 * @returns {{ achados: object[], pendentes: object[], limites: string[], resumo: object }}
 */
export function analisarNomesImportados({ dir, arquivos, foco = null, pacotesImportados }) {
  const achados = [];
  const limites = [];
  const indecididos = new Map(); // pacote -> { motivos:Set, usos:[], nomes:Set }
  const pendentes = new Map(); // chave -> { cwd, spec, nomes:Set, usos:[] }
  const cache = new Map();
  let conferidos = 0;
  const resumo = { importacoesLidas: 0, nomesConferidos: 0, nomesExistentes: 0, nomesIndecididos: 0, nomesInexistentes: 0 };

  const codigo = arquivos.filter((a) => nodeAdaptador.extensoes.includes(path.posix.extname(a)) && (foco === null || foco.has(a)));
  for (const rel of codigo) {
    const abs = path.join(dir, ...rel.split('/'));
    const texto = lerTexto(abs);
    if (texto === null || texto.length > 2 * 1024 * 1024) continue;
    const importadorTs = EXTENSOES_TS.has(path.posix.extname(rel));
    const nodeModules = pastasNodeModules(dir, rel);
    if (nodeModules.length === 0) continue;
    for (const imp of importacoesNomeadas(texto)) {
      if (/^\.{0,2}\/|^\.{1,2}$|[:!\\]/.test(imp.spec) || imp.spec.startsWith('#') || imp.spec.startsWith('~') || imp.spec.startsWith('@/') || imp.spec.startsWith('$')) continue;
      const nome = nomeDoPacote(imp.spec);
      if (!nome) continue;
      const info = pacotesImportados.get(nome);
      if (!info?.declarado || VERSAO_QUE_NAO_E_DO_REGISTRO.test(info.declarado.versao ?? '') || /^[\w.-]+\/[\w.-]+$/.test(info.declarado.versao ?? '')) continue;
      const subcaminho = imp.spec.slice(nome.length + 1).replace(/[?#].*$/, '');
      const pedidos = [
        ...imp.nomes.map((n) => ({ nome: n.nome, soTipo: n.soTipo, forma: 'nome' })),
        ...imp.usoDoNamespace.map((n) => ({ nome: n, soTipo: false, forma: 'namespace' })),
        ...imp.usoDoPadrao.filter((n) => !NOMES_DE_TODO_OBJETO.has(n)).map((n) => ({ nome: n, soTipo: false, forma: 'padrao' })),
      ];
      if (pedidos.length === 0) continue;
      resumo.importacoesLidas += 1;

      const chave = `${nodeModules.join('|')}::${nome}::${subcaminho}`;
      if (!cache.has(chave)) {
        const entradas = entradasDoPacote({ nome, subcaminho, nodeModules });
        const dts = entradas.dts.length > 0 ? nomesDosArquivos(entradas.dts, { ehDts: true }) : { nomes: new Set(), ok: false, motivo: 'nenhum arquivo de entrada', arquivos: [], estilos: new Set() };
        const js = entradas.js.length > 0 ? nomesDosArquivos(entradas.js, { ehDts: false }) : { nomes: new Set(), ok: false, motivo: entradas.semEntrada ?? 'nenhum arquivo de entrada', arquivos: [], estilos: new Set() };
        cache.set(chave, { entradas, dts, js });
      }
      const { entradas, dts, js } = cache.get(chave);
      const estiloDoJs = js.estilos.size === 1 ? [...js.estilos][0] : js.estilos.size === 0 ? 'nenhum' : 'misto';
      const usoEm = `${rel}:${imp.linha}`;
      for (const p of pedidos) {
        // O membro de um import padrão só vale quando o pacote é CommonJS lido por inteiro e sem tipos próprios (o padrão é o módulo todo).
        if (p.forma === 'padrao' && !(js.ok && estiloDoJs === 'cjs' && dts.arquivos.length === 0 && entradas.dts.length === 0)) continue;
        // O membro de um namespace só vale em módulo ESM lido por inteiro (em CommonJS o namespace tem regras próprias).
        if (p.forma === 'namespace' && !((importadorTs && dts.ok) || (!importadorTs && js.ok && estiloDoJs === 'esm' && (dts.ok || dts.motivo === 'nenhum arquivo de entrada')))) continue;
        resumo.nomesConferidos += 1;
        conferidos += 1;
        const d = decidirNome({ nome: p.nome, soTipo: p.soTipo, importadorTs, js, dts });
        if (d.situacao === 'existe') {
          resumo.nomesExistentes += 1;
        } else if (d.situacao === 'inexistente') {
          resumo.nomesInexistentes += 1;
          const consultados = new Set([...(d.fonte.includes('tipos') ? dts.nomes : []), ...(d.fonte.includes('código') ? js.nomes : [])]);
          achados.push({
            tipo: 'nome-inexistente-no-pacote',
            nivel: 'suspeita',
            arquivo: rel,
            linha: imp.linha,
            pacote: nome,
            nome: p.nome,
            descricao: `O arquivo usa "${p.nome}" do pacote "${imp.spec}" (versão instalada ${entradas.versao ?? 'desconhecida'}), e esse nome não consta no que o pacote exporta (lido de ${d.fonte} no disco, sem executar o pacote). Pode ser um método ou nome inventado ou de outra versão da biblioteca.`,
            evidencia: [
              `${usoEm}: ${p.forma === 'nome' ? `import { ${p.nome} }` : p.forma === 'namespace' ? `uso de ${imp.namespace}.${p.nome}(` : `uso de ${imp.padrao}.${p.nome}(`} de "${imp.spec}"`,
              `pacote ${nome}@${entradas.versao ?? '?'}; arquivos lidos: ${[...dts.arquivos, ...js.arquivos].map((a) => path.relative(dir, a).split(path.sep).join('/')).slice(0, 4).join(', ')}`,
              `nomes exportados (${consultados.size}): ${resumirLista(consultados)}`,
            ],
          });
        } else {
          resumo.nomesIndecididos += 1;
          const reg = indecididos.get(nome) ?? { motivos: new Set(), usos: [], nomes: new Set() };
          reg.motivos.add(d.motivo);
          reg.usos.push(usoEm);
          reg.nomes.add(p.nome);
          indecididos.set(nome, reg);
          if (!p.soTipo && p.forma === 'nome' && !(importadorTs && entradas.dts.length > 0)) {
            // Candidato a carregamento: valor, e (em TypeScript) o pacote não traz tipos que o carregamento possa contradizer.
            const cwd = path.dirname(abs);
            const k = `${cwd}::${imp.spec}`;
            const pend = pendentes.get(k) ?? { cwd, spec: imp.spec, pacote: nome, versao: entradas.versao, nomes: new Set(), usos: [] };
            pend.nomes.add(p.nome);
            pend.usos.push({ rel, linha: imp.linha });
            pendentes.set(k, pend);
          }
        }
      }
    }
  }

  if (indecididos.size > 0) {
    const [primeiro, reg] = [...indecididos].sort(([a], [b]) => (a < b ? -1 : 1))[0];
    const uso = reg.usos[0];
    achados.push({
      tipo: 'nomes-importados-nao-verificados',
      nivel: 'observacao',
      arquivo: uso.split(':').slice(0, -1).join(':'),
      linha: Number(uso.split(':').at(-1)),
      pacote: primeiro,
      descricao: `Os nomes importados de ${indecididos.size} pacote(s) não puderam ser conferidos sem executar o pacote (${[...indecididos.keys()].sort().slice(0, 8).join(', ')}${indecididos.size > 8 ? ', ...' : ''}): o que ele exporta não pode ser lido por inteiro do disco. Observação, não suspeita. Com --carregar-dependencias o motor pode carregar o pacote para conferir (isso executa código das dependências).`,
      evidencia: [...indecididos].sort(([a], [b]) => (a < b ? -1 : 1)).slice(0, 8).map(([pk, r]) => `${pk}: ${[...r.motivos][0]} (${[...r.nomes].slice(0, 5).join(', ')}; ${r.usos[0]})`),
    });
  }
  limites.push(
    'Nomes importados (import { a } from "pacote"): só de pacotes declarados e instalados em node_modules, lidos nos tipos (.d.ts) e, sem tipos, no JavaScript do pacote, sem executá-lo. Se o pacote usa "export =", reexporta tudo de outro pacote, vem empacotado ou monta os exports em tempo de execução, o nome não é conferido (observação). Import padrão (import x from) não é conferido; "import * as ns" e "import x" só têm os membros chamados ("ns.nome(") conferidos quando o módulo é lido por inteiro.',
  );
  return { achados, pendentes: [...pendentes.values()], limites, resumo, conferidos };
}

// ---------------------------------------------------------------------------------------------
// Carregamento (só com --carregar-dependencias): executa o pacote num processo filho

const ESPEC_SEGURA = /^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*(?:\/[A-Za-z0-9._~@+-]+)*$/;
const MARCA = 'CONTRAPROVA_NOMES';

/** Comando que carrega o pacote (import e require) e imprime as chaves. Sem aspas duplas dentro, para valer no cmd e no sh. */
export function comandoDeCarregamentoNode(spec) {
  if (!ESPEC_SEGURA.test(spec)) return null;
  return `node -e "(async()=>{const n=new Set();let ok=0;try{for(const k of Object.keys(await import('${spec}')))n.add(k);ok=1}catch(e){}try{for(const k of Object.keys(require('${spec}')))n.add(k);ok=1}catch(e){}console.log('${MARCA} '+ok+' '+[...n].join(' '))})()"`;
}

/** Lê a saída do carregamento: { ok, nomes } ou { ok: false }. */
export function lerCarregamentoNode(r) {
  if (!r || r.codigo !== 0 || r.tempoEsgotado || r.naoExecutavel || r.erroDeExecucao) return { ok: false, motivo: r?.tempoEsgotado ? 'tempo limite' : r?.erroDeExecucao ? String(r.erroDeExecucao).replace(/\.+$/, '') : `código ${r?.codigo ?? 'sem execução'}` };
  const linha = (r.saida ?? '').split(/\r?\n/).find((l) => l.startsWith(`${MARCA} `));
  if (!linha) return { ok: false, motivo: 'a saída não trouxe a lista de nomes' };
  const [, ok, ...nomes] = linha.trim().split(/\s+/);
  if (ok !== '1') return { ok: false, motivo: 'o pacote não pôde ser carregado (nem como módulo ES nem como CommonJS)' };
  return { ok: true, nomes: new Set(nomes) };
}

/** Achado de um pacote carregado: nomes que não estão nas chaves viram suspeita; o resto, nada. */
export function achadosDoCarregamento(pendente, carregamento, registro = null) {
  if (!carregamento.ok) {
    return [{
      tipo: 'pacote-nao-carregado',
      nivel: 'observacao',
      arquivo: pendente.usos[0].rel,
      linha: pendente.usos[0].linha,
      pacote: pendente.pacote,
      descricao: `O pacote "${pendente.spec}" não pôde ser carregado para conferir os nomes importados (${carregamento.motivo}): não há como afirmar nada sobre eles.`,
      evidencia: [`nomes não conferidos: ${[...pendente.nomes].sort().join(', ')}`],
    }];
  }
  const achados = [];
  for (const nome of [...pendente.nomes].sort()) {
    if (carregamento.nomes.has(nome)) continue;
    const uso = pendente.usos.find(() => true);
    achados.push({
      tipo: 'nome-inexistente-no-pacote',
      nivel: 'suspeita',
      arquivo: uso.rel,
      linha: uso.linha,
      pacote: pendente.pacote,
      nome,
      descricao: `O arquivo importa "${nome}" de "${pendente.spec}" (versão instalada ${pendente.versao ?? 'desconhecida'}), e o pacote, carregado de verdade num processo filho (--carregar-dependencias), não tem esse nome entre as suas chaves.`,
      evidencia: [`${uso.rel}:${uso.linha}`, `chaves do módulo (${carregamento.nomes.size}): ${resumirLista(carregamento.nomes)}`, ...(registro ? [`execução ${registro}`] : [])],
    });
  }
  return achados;
}

// ---------------------------------------------------------------------------------------------
// Python (só com --carregar-dependencias)

const MODULO_PY = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/;
const NOME_PY = /^[A-Za-z_][A-Za-z0-9_]*$/;
const MARCA_PY = 'CONTRAPROVA_FALTAM';

/** Comando Python que importa o módulo e lista os nomes que faltam (nem atributo, nem submódulo). */
export function comandoDeCarregamentoPython(modulo, nomes) {
  if (!MODULO_PY.test(modulo) || nomes.length === 0 || !nomes.every((n) => NOME_PY.test(n))) return null;
  const lista = nomes.map((n) => `'${n}'`).join(',');
  return `python -I -c "import importlib,importlib.util as u;m=importlib.import_module('${modulo}');ns=[${lista}];print('${MARCA_PY}',' '.join(n for n in ns if not (hasattr(m,n) or (hasattr(m,'__path__') and u.find_spec('${modulo}.'+n) is not None))))"`;
}

export function lerCarregamentoPython(r) {
  if (!r || r.codigo !== 0 || r.tempoEsgotado || r.naoExecutavel || r.erroDeExecucao) {
    return { ok: false, motivo: r?.tempoEsgotado ? 'tempo limite' : r?.erroDeExecucao ? String(r.erroDeExecucao).replace(/\.+$/, '') : `código ${r?.codigo ?? 'sem execução'} (o módulo não pôde ser importado ou o Python não está disponível)` };
  }
  const linha = (r.saida ?? '').split(/\r?\n/).find((l) => l.startsWith(`${MARCA_PY} `) || l.trim() === MARCA_PY);
  if (!linha) return { ok: false, motivo: 'a saída não trouxe a resposta' };
  return { ok: true, faltam: linha.trim().split(/\s+/).slice(1) };
}

/**
 * Importações "from pkg import nome" de nível superior, de módulos de terceiros instalados e declarados, para conferir carregando.
 * @returns {Array<{ modulo: string, nomes: Set<string>, usos: Array<{ rel: string, linha: number }>, distribuicoes: string[] }>}
 */
export function pendentesDePython({ imports, declarados, consulta, resolverLocal }) {
  const mapa = new Map();
  for (const { rel, imp } of imports) {
    if (imp.nivel > 0 || !imp.modulo || imp.nomes.length === 0) continue;
    if (resolverLocal(rel, imp).local) continue;
    const topo = imp.modulo.split('.')[0];
    if (consulta?.stdlib?.has(topo)) continue;
    const dists = consulta?.distribuicoes?.get(topo) ?? [];
    const norm = (n) => n.toLowerCase().replace(/[-_.]+/g, '-');
    if (dists.length === 0 || !dists.some((d) => declarados.has(norm(d)))) continue;
    const nomes = imp.nomes.filter((n) => n !== '*' && NOME_PY.test(n));
    if (nomes.length === 0) continue;
    const reg = mapa.get(imp.modulo) ?? { modulo: imp.modulo, nomes: new Set(), usos: [], distribuicoes: dists };
    for (const n of nomes) reg.nomes.add(n);
    reg.usos.push({ rel, linha: imp.linha });
    mapa.set(imp.modulo, reg);
  }
  return [...mapa.values()].sort((a, b) => (a.modulo < b.modulo ? -1 : 1));
}

export function achadosDoCarregamentoPython(pendente, carregamento, registro = null) {
  const uso = pendente.usos[0];
  if (!carregamento.ok) {
    return [{
      tipo: 'pacote-nao-carregado',
      nivel: 'observacao',
      arquivo: uso.rel,
      linha: uso.linha,
      pacote: pendente.modulo,
      descricao: `O módulo Python "${pendente.modulo}" não pôde ser carregado para conferir os nomes importados (${carregamento.motivo}): não há como afirmar nada sobre eles.`,
      evidencia: [`nomes não conferidos: ${[...pendente.nomes].sort().join(', ')}`],
    }];
  }
  return carregamento.faltam
    .filter((n) => pendente.nomes.has(n))
    .map((nome) => ({
      tipo: 'nome-inexistente-no-pacote',
      nivel: 'suspeita',
      arquivo: uso.rel,
      linha: uso.linha,
      pacote: pendente.modulo,
      nome,
      descricao: `O arquivo faz "from ${pendente.modulo} import ${nome}", e o módulo, importado de verdade num processo filho (--carregar-dependencias), não tem esse atributo nem um submódulo com esse nome.`,
      evidencia: [`${uso.rel}:${uso.linha}`, `distribuição(ões) instalada(s): ${pendente.distribuicoes.join(', ')}`, ...(registro ? [`execução ${registro}`] : [])],
    }));
}
