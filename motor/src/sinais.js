import { EXT_CODIGO, ehArquivoDeTeste, lerTexto, mascararCodigo } from './util.js';
import path from 'node:path';

// Procura sinais de implementação incompleta ou simulada em código que não é de teste.
// É heurística textual: cada achado é uma hipótese a investigar, nunca uma condenação,
// e nenhum achado muda a decisão.

export const LIMITE_DE_ITENS = 30;
export const LIMITE_POR_ARQUIVO = 5;
const TAMANHO_MAXIMO = 300 * 1024;

export const TIPOS_DE_SINAL = {
  'nao-implementado': 'lança erro dizendo que algo não está implementado',
  'corpo-vazio': 'função com corpo vazio (ou só pass, ou só ...)',
  marcador: 'marcador TODO, FIXME, XXX ou HACK em comentário',
  'nome-suspeito': 'texto placeholder, mock, fake, dummy ou stub em código que não é de teste',
};
const ORDEM = Object.keys(TIPOS_DE_SINAL);

const DIRS_DE_APOIO = /(?:^|\/)(?:__mocks__|mocks?|fakes?|testing)\//;
const RE_NAO_IMPLEMENTADO =
  /not\s+(?:yet\s+)?(?:been\s+)?implemented|unimplemented|NotImplemented|n[ãa]o\s+(?:foi\s+|est[áa]\s+)?implementad[oa]|a\s+implementar/i;
const RE_MARCADOR_JS = /(?:\/\/|\/\*|^\s*\*)[^\n]*(?<![\w./-])(?:TODO|FIXME|XXX|HACK)(?![\w./-])/;
const RE_MARCADOR_PY = /#[^\n]*(?<![\w./-])(?:TODO|FIXME|XXX|HACK)(?![\w./-])/;
// Palavra solta em minúsculas, nome em CamelCase ou em MAIÚSCULAS. "placeholder" seguido de = ou : (atributo de formulário) não conta.
const RE_NOME_SUSPEITO =
  /(?<![a-z])(?:placeholder(?!\s*[=:])|mock|fake|dummy|stub)|(?<![A-Za-z])(?:Placeholder|Mock|Fake|Dummy|Stub|PLACEHOLDER|MOCK|FAKE|DUMMY|STUB)|(?<=[a-z])(?:Placeholder|Mock|Fake|Dummy|Stub)(?![a-z])/;
const RE_FUNCAO_VAZIA_JS = /\bexport\s+(?:default\s+)?(?:async\s+)?function\s*\*?\s*[\w$]*\s*(?:<[^>]*>)?\s*\([^)]*\)\s*(?::\s*[^{;=]+?)?\s*\{\s*\}/g;
const RE_ARROW_VAZIA_JS = /\bexport\s+const\s+[\w$]+\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|[\w$]+)\s*(?::\s*[^=>{]+)?=>\s*\{\s*\}/g;
const RE_DEF_PY = /^(\s*)(?:async\s+)?def\s+\w+\s*\(.*\)\s*(?:->\s*[^:]+)?:\s*(.*)$/;

function linhaDe(texto, indice) {
  let n = 1;
  for (let i = 0; i < indice; i++) if (texto.charCodeAt(i) === 10) n++;
  return n;
}

function recuo(linha) {
  return linha.length - linha.trimStart().length;
}

function sinaisJs(raw, mascarado) {
  const achados = [];
  const linhasRaw = raw.split('\n');
  const linhasMasc = mascarado.split('\n');
  linhasRaw.forEach((l, i) => {
    const m = linhasMasc[i] ?? '';
    if (/\bthrow\b/.test(m) && RE_NAO_IMPLEMENTADO.test(l)) achados.push({ tipo: 'nao-implementado', linha: i + 1 });
    else if (RE_MARCADOR_JS.test(l)) achados.push({ tipo: 'marcador', linha: i + 1 });
    else if (RE_NOME_SUSPEITO.test(l)) achados.push({ tipo: 'nome-suspeito', linha: i + 1 });
  });
  for (const re of [RE_FUNCAO_VAZIA_JS, RE_ARROW_VAZIA_JS]) {
    for (const r of mascarado.matchAll(re)) achados.push({ tipo: 'corpo-vazio', linha: linhaDe(mascarado, r.index) });
  }
  return achados;
}

function sinaisPy(raw, mascarado) {
  const achados = [];
  const linhasRaw = raw.split('\n');
  const linhasMasc = mascarado.split('\n');
  const ehProtocolo = /\bProtocol\b/.test(raw);
  linhasRaw.forEach((l, i) => {
    const m = linhasMasc[i] ?? '';
    if (/\braise\b/.test(m) && RE_NAO_IMPLEMENTADO.test(l)) {
      const j = defQueContem(linhasMasc, i);
      if (j === -1 || !decoradoComo(linhasMasc, j, /abstractmethod|overload/)) achados.push({ tipo: 'nao-implementado', linha: i + 1 });
    } else if (RE_MARCADOR_PY.test(l)) achados.push({ tipo: 'marcador', linha: i + 1 });
    else if (RE_NOME_SUSPEITO.test(l)) achados.push({ tipo: 'nome-suspeito', linha: i + 1 });
  });
  for (let i = 0; i < linhasMasc.length; i++) {
    const def = RE_DEF_PY.exec(linhasMasc[i]);
    if (!def) continue;
    const base = def[1].length;
    const resto = def[2].trim();
    let corpo = [];
    if (resto !== '') corpo = [resto];
    else {
      for (let j = i + 1; j < linhasMasc.length; j++) {
        const t = linhasMasc[j];
        if (t.trim() === '') continue;
        if (recuo(t) <= base) break;
        corpo.push(t.trim());
      }
    }
    // O mascaramento deixa as aspas de um docstring: elas não contam como corpo.
    corpo = corpo.filter((c) => !/^(?:"{3}|'{3})\s*(?:"{3}|'{3})?$/.test(c));
    const vazio = corpo.length > 0 && corpo.every((c) => c === 'pass' || (c === '...' && !ehProtocolo));
    if (vazio && !decoradoComo(linhasMasc, i, /abstractmethod|overload/)) achados.push({ tipo: 'corpo-vazio', linha: i + 1 });
  }
  return achados;
}

/** Índice da linha do def que contém a linha i (recuo menor), ou -1. */
function defQueContem(linhasMasc, i) {
  const base = recuo(linhasMasc[i]);
  for (let j = i - 1; j >= 0; j--) {
    const t = linhasMasc[j];
    if (t.trim() === '' || recuo(t) >= base) continue;
    return /^\s*(?:async\s+)?def\b/.test(t) ? j : -1;
  }
  return -1;
}

function decoradoComo(linhasMasc, i, re) {
  for (let j = i - 1; j >= 0; j--) {
    const t = linhasMasc[j].trim();
    if (t === '') continue;
    if (!t.startsWith('@')) return false;
    if (re.test(t)) return true;
  }
  return false;
}

/** Recebe a lista de arquivos (caminhos relativos já sem as pastas ignoradas) e devolve os sinais. */
export function procurarSinais(dir, arquivos) {
  const todos = [];
  const totais = Object.fromEntries(ORDEM.map((t) => [t, 0]));
  for (const rel of arquivos) {
    if (!EXT_CODIGO.test(rel) || ehArquivoDeTeste(rel)) continue;
    if (/\.min\.[cm]?js$|\.d\.ts$/.test(rel) || DIRS_DE_APOIO.test(rel) || path.posix.basename(rel) === 'conftest.py') continue;
    const raw = lerTexto(path.join(dir, ...rel.split('/')));
    if (raw === null || raw.length > TAMANHO_MAXIMO) continue;
    const texto = raw.replace(/\r\n/g, '\n');
    const python = rel.endsWith('.py');
    const mascarado = mascararCodigo(texto, python);
    const vistos = new Set();
    const achados = (python ? sinaisPy(texto, mascarado) : sinaisJs(texto, mascarado)).filter((a) => {
      const chave = `${a.tipo}:${a.linha}`;
      if (vistos.has(chave)) return false;
      vistos.add(chave);
      return true;
    });
    const linhas = texto.split('\n');
    for (const a of achados) {
      totais[a.tipo]++;
      todos.push({ ...a, arquivo: rel, trecho: linhas[a.linha - 1].trim().replace(/`/g, "'").slice(0, 100) });
    }
  }
  todos.sort((a, b) => ORDEM.indexOf(a.tipo) - ORDEM.indexOf(b.tipo) || (a.arquivo < b.arquivo ? -1 : a.arquivo > b.arquivo ? 1 : a.linha - b.linha));
  const porArquivo = new Map();
  const itens = [];
  for (const a of todos) {
    const chave = `${a.tipo}:${a.arquivo}`;
    const n = porArquivo.get(chave) ?? 0;
    if (n >= LIMITE_POR_ARQUIVO || itens.length >= LIMITE_DE_ITENS) continue;
    porArquivo.set(chave, n + 1);
    itens.push(a);
  }
  return {
    natureza: 'hipóteses a investigar por heurística textual, não verificadas e sem efeito na decisão',
    total: todos.length,
    totais,
    itens,
    omitidos: todos.length - itens.length,
    limites: [
      `Só os primeiros ${LIMITE_DE_ITENS} sinais são listados, no máximo ${LIMITE_POR_ARQUIVO} por tipo em cada arquivo; os totais contam todos.`,
      'Só arquivos JavaScript, TypeScript e Python que não são de teste, fora das pastas ignoradas, de mocks e de exemplos.',
      'Em Python só vale assinatura de def numa linha só; métodos com @abstractmethod ou @overload e arquivos que usam Protocol não contam como corpo vazio.',
      'Funções JavaScript vazias só contam quando exportadas.',
      'O marcador TODO e as demais palavras só contam como palavra isolada (sem letra, dígito, ponto, barra ou hífen colados, então a máscara "XX.XXX.XXX/XXXX-XX" não conta) e são procurados em linhas de comentário e em texto: um texto que imite um comentário gera falso positivo.',
    ],
  };
}
