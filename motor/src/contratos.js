// R14, contratos declarados que o gerador de testes recebe: assinaturas com tipos (TypeScript e .d.ts), JSDoc (@param, @returns),
// type hints e docstrings do Python e assinaturas de funções exportadas do Go. Só declarações: o CORPO das funções nunca entra.
// Cada item diz de onde veio (arquivo:linha) e a natureza: "contrato declarado" (há tipo, JSDoc ou docstring que o autor escreveu)
// ou "hipótese" (só o nome e os parâmetros, sem tipo: o gerador não deve tratá-los como especificação).
// A leitura é textual, sobre o código mascarado (sem comentários nem conteúdo de textos). O limite de tamanho de cada campo
// existe também para que um erro de leitura nunca despeje código no payload.
import path from 'node:path';
import { lerTexto } from './util.js';
import { adaptadorDoArquivo, mascarar } from './ecossistemas/index.js';
import nodeAdaptador from './ecossistemas/node.js';
import pythonAdaptador from './ecossistemas/python.js';
import goAdaptador from './ecossistemas/go.js';
import { linhaDoIndice } from './imports.js';

export const NATUREZA_CONTRATO = 'contrato declarado';
export const NATUREZA_HIPOTESE = 'hipótese';
const LIMITE_DA_ASSINATURA = 400;
const LIMITE_DA_DECLARACAO_DE_TIPO = 600;
const LIMITE_DA_DOCUMENTACAO = 500;
const LIMITE_DO_ARQUIVO = 1024 * 1024;
const IDENT = '[A-Za-z_$][\\w$]*';

const compactar = (t, n = LIMITE_DA_ASSINATURA) => t.replace(/\s+/g, ' ').trim().slice(0, n);

/** Índice do fecho que casa com o abre em m[i] ("(", "[", "{" ou "<"), ou -1. */
function fechar(m, i, limite = 20000) {
  const abre = m[i];
  const fecha = { '(': ')', '[': ']', '{': '}', '<': '>' }[abre];
  let prof = 0;
  for (let j = i; j < Math.min(m.length, i + limite); j += 1) {
    const c = m[j];
    if (abre === '<' && c === '=' && m[j + 1] === '>') {
      j += 1;
      continue;
    }
    if (c === abre) prof += 1;
    else if (c === fecha) {
      prof -= 1;
      if (prof === 0) return j;
    }
  }
  return -1;
}

const proximoNaoEspaco = (m, i) => {
  let j = i;
  while (j < m.length && /\s/.test(m[j])) j += 1;
  return j;
};

/**
 * Fim do tipo de retorno de uma função TypeScript, a partir do ")" dos parâmetros: devolve o índice onde o cabeçalho acaba
 * (o "{" do corpo ou o ";"), ou -1 se não achou um terminador seguro (então o chamador não inclui o retorno).
 */
function fimDoRetorno(m, aposParenteses) {
  let j = proximoNaoEspaco(m, aposParenteses);
  if (m[j] !== ':') return j;
  j += 1;
  let prof = 0;
  let ultimo = ':';
  const limite = Math.min(m.length, aposParenteses + 800);
  while (j < limite) {
    const c = m[j];
    if (/\s/.test(c)) {
      j += 1;
      continue;
    }
    if (c === '=' && m[j + 1] === '>') {
      ultimo = '=>';
      j += 2;
      continue;
    }
    if (prof === 0 && c === ';') return j;
    if (c === '{') {
      const literal = prof > 0 || ultimo.endsWith('=>') || '|&<,([=:'.includes(ultimo.at(-1));
      if (!literal) return j;
      const f = fechar(m, j);
      if (f === -1) return -1;
      j = f + 1;
      ultimo = '}';
      continue;
    }
    if ('(['.includes(c) || c === '<') prof += 1;
    else if (')]>'.includes(c)) prof -= 1;
    ultimo = c;
    j += 1;
  }
  return -1;
}

/** Fim do tipo anotado de uma constante ("export const x: Tipo = ..." ou "...: Tipo;"): índice do "=" ou ";" de nível zero, ou -1. */
function fimDaAnotacao(m, inicio) {
  let prof = 0;
  const limite = Math.min(m.length, inicio + 800);
  for (let j = inicio; j < limite; j += 1) {
    const c = m[j];
    if (c === '=' && m[j + 1] === '>') {
      j += 1;
      continue;
    }
    if ('([{<'.includes(c)) prof += 1;
    else if (')]}>'.includes(c)) prof -= 1;
    else if (prof === 0 && (c === '=' || c === ';')) return j;
  }
  return -1;
}

/** Tags de contrato do bloco JSDoc logo antes de "indice" (@param, @returns, @throws, @type): só as linhas das tags. */
function jsdocAntes(original, indice) {
  const antes = original.slice(Math.max(0, indice - 3000), indice).replace(/\s+$/, '');
  if (!antes.endsWith('*/')) return [];
  const ini = antes.lastIndexOf('/**');
  if (ini === -1) return [];
  const bloco = antes.slice(ini + 3, -2);
  const tags = [];
  for (const linha of bloco.split('\n')) {
    const t = linha.replace(/^\s*\*?\s?/, '').trim();
    if (/^@(?:param|arg|argument|returns?|throws?|exception|type|typedef|template|property|prop)\b/.test(t)) tags.push(compactar(t, 200));
  }
  return tags.slice(0, 10);
}

const temTipoNoJsdoc = (tags) => tags.some((t) => /\{[^}]+\}/.test(t));

function declaracaoDeTipo(m, original, inicioDaDeclaracao, aposNome) {
  // interface X { ... } (balanceado) ou type X = ...; (até o ponto e vírgula de nível zero). Sempre limitado.
  const limite = Math.min(m.length, aposNome + 2000);
  let prof = 0;
  let vistoIgual = false;
  for (let j = aposNome; j < limite; j += 1) {
    const c = m[j];
    if (c === '=' && m[j + 1] === '>') {
      j += 1;
      continue;
    }
    if (prof === 0 && c === '=') vistoIgual = true;
    if (prof === 0 && c === ';') return compactar(original.slice(inicioDaDeclaracao, j), LIMITE_DA_DECLARACAO_DE_TIPO);
    if (c === '{' && prof === 0 && !vistoIgual) {
      const f = fechar(m, j);
      return compactar(original.slice(inicioDaDeclaracao, f === -1 ? j : f + 1), LIMITE_DA_DECLARACAO_DE_TIPO);
    }
    if ('([{<'.includes(c)) prof += 1;
    else if (')]}>'.includes(c)) prof -= 1;
  }
  return compactar(original.slice(inicioDaDeclaracao, aposNome), LIMITE_DA_DECLARACAO_DE_TIPO);
}

/** Contratos de um arquivo Node.js, TypeScript ou .d.ts. */
export function contratosDeNode(original, rel) {
  const m = mascarar(original, nodeAdaptador.lexico);
  const ehDts = /\.d\.[cm]?ts$/.test(rel);
  const ehTs = ehDts || /\.[cm]?tsx?$/.test(rel);
  const itens = [];
  const jaTem = new Set();
  const adicionar = (item, idx) => {
    if (jaTem.has(`${item.tipo}:${item.nome}`)) return;
    jaTem.add(`${item.tipo}:${item.nome}`);
    itens.push({ ...item, origem: `${rel}:${linhaDoIndice(original, idx)}` });
  };

  // Funções: export [declare] [default] [async] function [*] nome [<...>] (params) [: retorno]
  for (const x of m.matchAll(new RegExp(`(?<![.\\w$])(?:export\\s+(?:default\\s+)?)?(?:declare\\s+)?(?:async\\s+)?function\\s*\\*?\\s*(${IDENT})\\s*`, 'g'))) {
    if (!/^export\b/.test(x[0]) && !ehDts) continue;
    let j = x.index + x[0].length;
    if (m[j] === '<') {
      const f = fechar(m, j);
      if (f === -1) continue;
      j = f + 1;
      j = proximoNaoEspaco(m, j);
    }
    if (m[j] !== '(') continue;
    const f = fechar(m, j);
    if (f === -1) continue;
    const fim = fimDoRetorno(m, f + 1);
    const ate = fim === -1 ? f + 1 : fim;
    const inicio = x.index + x[0].search(/(?:async\s+)?function/);
    const assinatura = compactar(original.slice(inicio, ate));
    const jsdoc = jsdocAntes(original, x.index);
    const comTipo = ehDts || (ehTs && (/:\s*\S/.test(original.slice(j, f)) || (fim !== -1 && m[proximoNaoEspaco(m, f + 1)] === ':'))) || temTipoNoJsdoc(jsdoc);
    adicionar({ nome: x[1], tipo: 'funcao', assinatura, ...(jsdoc.length > 0 ? { documentacao: jsdoc } : {}), natureza: comTipo ? NATUREZA_CONTRATO : NATUREZA_HIPOTESE }, x.index);
  }

  // Constantes: export const nome [: Tipo] = [async] [<..>] (params) [: retorno] => ...  ou  = function (...) ...
  for (const x of m.matchAll(new RegExp(`(?<![.\\w$])export\\s+(?:declare\\s+)?(?:const|let|var)\\s+(${IDENT})`, 'g'))) {
    let j = x.index + x[0].length;
    let anotacao = null;
    const k = proximoNaoEspaco(m, j);
    if (m[k] === ':') {
      const fim = fimDaAnotacao(m, k + 1);
      if (fim === -1) {
        adicionar({ nome: x[1], tipo: 'valor', assinatura: null, natureza: NATUREZA_HIPOTESE }, x.index);
        continue;
      }
      anotacao = compactar(original.slice(k + 1, fim), 300);
      j = fim;
    } else j = k;
    const jsdoc = jsdocAntes(original, x.index);
    if (m[j] !== '=' || m[j + 1] === '=') {
      adicionar({ nome: x[1], tipo: 'valor', assinatura: anotacao ? `${x[1]}: ${anotacao}` : null, ...(jsdoc.length > 0 ? { documentacao: jsdoc } : {}), natureza: anotacao || temTipoNoJsdoc(jsdoc) ? NATUREZA_CONTRATO : NATUREZA_HIPOTESE }, x.index);
      continue;
    }
    let p = proximoNaoEspaco(m, j + 1);
    const async = /^async\b/.test(m.slice(p, p + 6));
    if (async) p = proximoNaoEspaco(m, p + 5);
    const ehFuncaoExpr = /^function\b/.test(m.slice(p, p + 8));
    if (ehFuncaoExpr) p = proximoNaoEspaco(m, p + 8);
    if (m[p] === '*') p = proximoNaoEspaco(m, p + 1);
    const nomeDaExpr = new RegExp(`^${IDENT}`).exec(m.slice(p));
    if (ehFuncaoExpr && nomeDaExpr) p = proximoNaoEspaco(m, p + nomeDaExpr[0].length);
    if (m[p] === '<') {
      const f = fechar(m, p);
      p = f === -1 ? p : proximoNaoEspaco(m, f + 1);
    }
    let assinatura = null;
    let comTipo = Boolean(anotacao);
    if (m[p] === '(') {
      const f = fechar(m, p);
      if (f !== -1) {
        let fimDoCab = f + 1;
        const depois = proximoNaoEspaco(m, f + 1);
        if (ehFuncaoExpr) {
          const fim = fimDoRetorno(m, f + 1);
          fimDoCab = fim === -1 ? f + 1 : fim;
        } else if (m[depois] === '=' && m[depois + 1] === '>') {
          fimDoCab = depois + 2;
        } else if (m[depois] === ':') {
          // retorno anotado: até o "=>" de nível zero
          const limite = Math.min(m.length, f + 800);
          let prof = 0;
          let achou = -1;
          for (let q = depois + 1; q < limite; q += 1) {
            const c = m[q];
            if (c === '=' && m[q + 1] === '>' && prof === 0) {
              achou = q + 2;
              break;
            }
            if (c === '=' && m[q + 1] === '>') {
              q += 1;
              continue;
            }
            if ('([{<'.includes(c)) prof += 1;
            else if (')]}>'.includes(c)) prof -= 1;
            else if (c === ';' && prof === 0) break;
          }
          fimDoCab = achou === -1 ? f + 1 : achou;
        } else fimDoCab = -1;
        if (fimDoCab !== -1) {
          const cabecalho = original.slice(p, fimDoCab).replace(/\s*(?:=>|\{|;)\s*$/, '');
          assinatura = compactar(`${x[1]}${anotacao ? `: ${anotacao}` : ''} = ${async ? 'async ' : ''}${ehFuncaoExpr ? 'function ' : ''}${cabecalho}`.replace(/\s*=>\s*$/, ''));
          comTipo = comTipo || ehDts || (ehTs && (/:\s*\S/.test(original.slice(p, f)) || m[depois] === ':'));
        }
      }
    } else if (!ehFuncaoExpr) {
      const unico = new RegExp(`^(${IDENT})\\s*=>`).exec(m.slice(p));
      if (unico) assinatura = compactar(`${x[1]} = ${async ? 'async ' : ''}${unico[1]} =>`);
    }
    adicionar({ nome: x[1], tipo: assinatura ? 'funcao' : 'valor', assinatura: assinatura ?? (anotacao ? `${x[1]}: ${anotacao}` : null), ...(jsdoc.length > 0 ? { documentacao: jsdoc } : {}), natureza: comTipo || temTipoNoJsdoc(jsdoc) ? NATUREZA_CONTRATO : NATUREZA_HIPOTESE }, x.index);
  }

  // Classes: só o cabeçalho (nome e herança), nunca o corpo.
  for (const x of m.matchAll(new RegExp(`(?<![.\\w$])export\\s+(?:default\\s+)?(?:declare\\s+)?(?:abstract\\s+)?class\\s+(${IDENT})`, 'g'))) {
    const abre = m.indexOf('{', x.index);
    if (abre === -1) continue;
    const cab = compactar(original.slice(x.index, abre)).replace(/^export\s+(?:default\s+)?(?:declare\s+)?/, '');
    adicionar({ nome: x[1], tipo: 'classe', assinatura: cab, natureza: NATUREZA_CONTRATO }, x.index);
  }

  // Interfaces, aliases de tipo e enums: declaração pura (enum, só o nome).
  for (const x of m.matchAll(new RegExp(`(?<![.\\w$])export\\s+(?:declare\\s+)?(interface|type|(?:const\\s+)?enum)\\s+(${IDENT})`, 'g'))) {
    if (!ehTs) continue;
    if (x[1].endsWith('enum')) {
      adicionar({ nome: x[2], tipo: 'tipo', assinatura: `enum ${x[2]}`, natureza: NATUREZA_CONTRATO }, x.index);
      continue;
    }
    const decl = declaracaoDeTipo(m, original, x.index, x.index + x[0].length).replace(/^export\s+(?:declare\s+)?/, '');
    adicionar({ nome: x[2], tipo: 'tipo', assinatura: decl, natureza: NATUREZA_CONTRATO }, x.index);
  }

  // CommonJS e exports sem tipo: só o nome, como hipótese.
  for (const x of m.matchAll(new RegExp(`(?<![.\\w$])(?:module\\.)?exports\\.(${IDENT})\\s*=\\s*(?:async\\s+)?(?:function\\s*\\*?\\s*(?:${IDENT})?\\s*(\\()?)?`, 'g'))) {
    const jsdoc = jsdocAntes(original, x.index);
    let assinatura = null;
    if (x[2] === '(' || /function/.test(x[0])) {
      const p = x.index + x[0].length - 1;
      const f = m[p] === '(' ? fechar(m, p) : -1;
      if (f !== -1) assinatura = compactar(`${x[1]}${original.slice(p, f + 1)}`);
    }
    adicionar({ nome: x[1], tipo: assinatura ? 'funcao' : 'exportado', assinatura, ...(jsdoc.length > 0 ? { documentacao: jsdoc } : {}), natureza: temTipoNoJsdoc(jsdoc) ? NATUREZA_CONTRATO : NATUREZA_HIPOTESE }, x.index);
  }
  return itens;
}

/** Contratos de um arquivo Python: funções e classes públicas de nível superior, com type hints e docstring. */
export function contratosDePython(original, rel) {
  const m = mascarar(original, pythonAdaptador.lexico);
  const itens = [];
  const linhas = original.split('\n');
  const inicios = [];
  let acumulado = 0;
  for (const l of linhas) {
    inicios.push(acumulado);
    acumulado += l.length + 1;
  }
  const docstringApos = (indiceDaLinha) => {
    let k = indiceDaLinha + 1;
    while (k < linhas.length && linhas[k].trim() === '') k += 1;
    const resto = original.slice(inicios[k] ?? original.length).replace(/^[ \t]+/, '');
    const t = /^(?:[rRuU]{0,2})("""|'''|"|')/.exec(resto);
    if (!t) return null;
    const delim = t[1];
    const corpo = resto.slice(t[0].length);
    const fim = corpo.indexOf(delim);
    if (fim === -1) return null;
    const texto = corpo.slice(0, fim);
    if (delim.length === 1 && texto.includes('\n')) return null;
    return compactar(texto, LIMITE_DA_DOCUMENTACAO) || null;
  };
  for (const x of m.matchAll(/^(async\s+)?def\s+([A-Za-z]\w*)\s*\(/gm)) {
    const abre = x.index + x[0].length - 1;
    const f = fechar(m, abre);
    if (f === -1) continue;
    let j = proximoNaoEspaco(m, f + 1);
    let retorno = '';
    if (m.startsWith('->', j)) {
      const limite = Math.min(m.length, j + 400);
      let prof = 0;
      let q = j + 2;
      for (; q < limite; q += 1) {
        const c = m[q];
        if ('([{'.includes(c)) prof += 1;
        else if (')]}'.includes(c)) prof -= 1;
        else if (c === ':' && prof === 0) break;
        else if (c === '\n' && prof === 0) break;
      }
      if (m[q] !== ':') continue;
      retorno = ` ${compactar(original.slice(j, q), 200)}`;
      j = q;
    }
    if (m[j] !== ':') continue;
    const params = original.slice(abre + 1, f);
    const assinatura = compactar(`${x[1] ? 'async ' : ''}def ${x[2]}(${compactar(params, 300)})${retorno}`);
    const doc = docstringApos(linhaDoIndice(original, f) - 1);
    const comTipo = /[A-Za-z_]\w*\s*:\s*\S/.test(params) || retorno !== '' || doc !== null;
    if (x[2].startsWith('_')) continue;
    itens.push({ nome: x[2], tipo: 'funcao', assinatura, ...(doc ? { documentacao: [doc] } : {}), natureza: comTipo ? NATUREZA_CONTRATO : NATUREZA_HIPOTESE, origem: `${rel}:${linhaDoIndice(original, x.index)}` });
  }
  for (const x of m.matchAll(/^class\s+([A-Za-z]\w*)\s*(\([^)]*\))?\s*:/gm)) {
    if (x[1].startsWith('_')) continue;
    const doc = docstringApos(linhaDoIndice(original, x.index) - 1);
    itens.push({ nome: x[1], tipo: 'classe', assinatura: compactar(`class ${x[1]}${x[2] ?? ''}`, 200), ...(doc ? { documentacao: [doc] } : {}), natureza: doc || x[2] ? NATUREZA_CONTRATO : NATUREZA_HIPOTESE, origem: `${rel}:${linhaDoIndice(original, x.index)}` });
  }
  return itens;
}

/** Contratos de um arquivo Go: funções, métodos e tipos exportados (só a declaração). */
export function contratosDeGo(original, rel) {
  const m = mascarar(original, goAdaptador.lexico);
  const itens = [];
  const docDe = (indice) => {
    const antes = original.slice(0, indice).split('\n');
    antes.pop();
    const doc = [];
    while (antes.length > 0 && /^\s*\/\//.test(antes.at(-1))) doc.unshift(antes.pop().replace(/^\s*\/\/\s?/, '').trim());
    return doc.length > 0 ? [compactar(doc.join(' '), LIMITE_DA_DOCUMENTACAO)] : null;
  };
  for (const x of m.matchAll(/^func\s+(?:\(([^)]*)\)\s*)?([A-Z]\w*)\s*(\[[^\]]*\])?\s*\(/gm)) {
    const abre = x.index + x[0].length - 1;
    const f = fechar(m, abre);
    if (f === -1) continue;
    let j = proximoNaoEspaco(m, f + 1);
    if (m[j] === '(') {
      const g = fechar(m, j);
      if (g === -1) continue;
      j = g + 1;
    } else {
      // um só resultado: até o "{" do corpo (que não é de struct{} nem interface{}) ou o fim da linha
      let q = j;
      while (q < m.length && m[q] !== '\n') {
        if (m[q] === '{') {
          if (/(?:struct|interface)\s*$/.test(m.slice(j, q))) {
            const g = fechar(m, q);
            q = g === -1 ? m.length : g + 1;
            continue;
          }
          break;
        }
        q += 1;
      }
      j = q;
    }
    const assinatura = compactar(original.slice(x.index, j));
    const doc = docDe(x.index);
    const receptor = x[1] ? /(?:\*\s*)?([A-Za-z_]\w*)\s*$/.exec(x[1].trim())?.[1] : null;
    itens.push({ nome: receptor ? `${receptor}.${x[2]}` : x[2], tipo: receptor ? 'metodo' : 'funcao', assinatura, ...(doc ? { documentacao: doc } : {}), natureza: NATUREZA_CONTRATO, origem: `${rel}:${linhaDoIndice(original, x.index)}` });
  }
  for (const x of m.matchAll(/^type\s+([A-Z]\w*)\s+(struct|interface)\s*\{/gm)) {
    const abre = x.index + x[0].length - 1;
    const f = fechar(m, abre);
    const decl = f === -1 ? `type ${x[1]} ${x[2]}` : compactar(original.slice(x.index, f + 1), LIMITE_DA_DECLARACAO_DE_TIPO);
    const doc = docDe(x.index);
    itens.push({ nome: x[1], tipo: 'tipo', assinatura: decl, ...(doc ? { documentacao: doc } : {}), natureza: NATUREZA_CONTRATO, origem: `${rel}:${linhaDoIndice(original, x.index)}` });
  }
  return itens;
}

/**
 * Contratos dos arquivos de código (sem testes), no máximo "maximoDeItens". Cada item: { nome, tipo, assinatura, documentacao?, natureza, origem }.
 * @returns {{ contratos: Array<{ arquivo: string, itens: object[] }>, omitidos: number, total: number }}
 */
export function coletarContratos(dir, arquivos, { maximoDeArquivos = 300, maximoDeItens = 2000 } = {}) {
  const contratos = [];
  let total = 0;
  let omitidos = 0;
  for (const rel of arquivos) {
    const adaptador = adaptadorDoArquivo(rel);
    if (!adaptador || adaptador.ehArquivoDeTeste(rel) || !['node', 'python', 'go'].includes(adaptador.id)) continue;
    if (contratos.length >= maximoDeArquivos || total >= maximoDeItens) {
      omitidos += 1;
      continue;
    }
    const bruto = lerTexto(path.join(dir, ...rel.split('/')));
    if (bruto === null || bruto.length > LIMITE_DO_ARQUIVO) continue;
    const original = bruto.replace(/\r\n/g, '\n');
    let itens = [];
    try {
      itens = adaptador.id === 'node' ? contratosDeNode(original, rel) : adaptador.id === 'python' ? contratosDePython(original, rel) : contratosDeGo(original, rel);
    } catch {
      itens = [];
    }
    if (itens.length === 0) continue;
    const restante = maximoDeItens - total;
    const cortados = itens.slice(0, restante);
    total += cortados.length;
    contratos.push({ arquivo: rel, itens: cortados });
  }
  return { contratos, omitidos, total };
}
