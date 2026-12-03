// Peças compartilhadas pelos adaptadores. Não depende do núcleo (util.js) para que o núcleo possa
// depender dos adaptadores sem ciclo.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

export function lerTexto(abs) {
  try {
    return fs.readFileSync(abs, 'utf8');
  } catch {
    return null;
  }
}

/** Quantas vezes o regex casa no texto. */
export function contar(regex, texto) {
  const g = regex.global ? regex : new RegExp(regex.source, `${regex.flags}g`);
  return (texto.match(g) || []).length;
}

/** Lê um JSON do disco: { existe, dados } ou { existe, invalido }. */
export function lerJson(abs) {
  const t = lerTexto(abs);
  if (t === null) return { existe: false };
  try {
    return { existe: true, dados: JSON.parse(t) };
  } catch {
    return { existe: true, invalido: true };
  }
}

/** Regras de troca de operadores que valem para as linguagens da família C e do Python. */
export const REGRAS_DE_OPERADORES = [
  { re: /===/g, para: '!==' },
  { re: /!==/g, para: '===' },
  { re: /(?<![=!<>])==(?!=)/g, para: '!=' },
  { re: /(?<![!=])!=(?!=)/g, para: '==' },
  { re: / < /g, para: ' >= ' },
  { re: / > /g, para: ' <= ' },
  { re: / <= /g, para: ' > ' },
  { re: / >= /g, para: ' < ' },
  { re: / \+ /g, para: ' - ' },
  { re: / - /g, para: ' + ' },
];

export const RE_NAO_IMPLEMENTADO =
  /not\s+(?:yet\s+)?(?:been\s+)?implemented|unimplemented|NotImplemented|n[ãa]o\s+(?:foi\s+|est[áa]\s+)?implementad[oa]|a\s+implementar/i;
// Palavra solta em minúsculas, nome em CamelCase ou em MAIÚSCULAS. "placeholder" como atributo ou prop de interface (placeholder= , placeholder: , placeholder?: , placeholder, , {placeholder}, obj.placeholder, ::placeholder) não conta.
export const RE_NOME_SUSPEITO =
  /(?<![a-z])(?:(?<![.:{])placeholder(?![\w-]|\s*[?=:,})\];])|mock|fake|dummy|stub)|(?<![A-Za-z])(?:Placeholder|Mock|Fake|Dummy|Stub|PLACEHOLDER|MOCK|FAKE|DUMMY|STUB)|(?<=[a-z])(?:Placeholder|Mock|Fake|Dummy|Stub)(?![a-z])/;
// Literal de expressão regular do JavaScript: começa depois de ( = , : ! & | ? [ { ; ou de return, e termina na barra seguida de flags.
const RE_LITERAL_DE_REGEX = /(^\s*|[=(,:!&|?[{;]\s*|\breturn\s+)(\/(?![/*])(?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\\n[])+\/[dgimsuvy]*)/g;
const RE_USO_DE_DETECTOR = /(?<![\w.])[A-Za-z_$][\w$]*\.(?:test|exec|match|matchAll|source)\b/g;
const RE_CONSTANTE_DE_REGEX = /^\s*(?:export\s+)?(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*=\s*[;,]?\s*$/;

/**
 * Nome suspeito (as palavras de RE_NOME_SUSPEITO) em uma linha de JavaScript ou TypeScript, sem o ruído de um detector:
 * o texto dentro de um literal de regex (o padrão que procura a palavra, não a palavra usada como dado), a constante que só
 * guarda esse regex e o uso dela (NOME.test(...)). A palavra em texto, em comentário, em nome de variável com valor
 * e em código comum continua valendo.
 */
export function temNomeSuspeitoEmJs(linha) {
  if (!RE_NOME_SUSPEITO.test(linha)) return false;
  let tirouRegex = false;
  let resto = linha.replace(RE_LITERAL_DE_REGEX, (_, antes, regex) => {
    tirouRegex = true;
    return antes + ' '.repeat(regex.length);
  });
  if (tirouRegex && RE_CONSTANTE_DE_REGEX.test(resto)) return false;
  resto = resto.replace(RE_USO_DE_DETECTOR, (m) => ' '.repeat(m.length));
  return RE_NOME_SUSPEITO.test(resto);
}

/** Marcador TODO, FIXME, XXX ou HACK em comentário de linha ou de bloco no estilo C. */
export const RE_MARCADOR_ESTILO_C = /(?:\/\/|\/\*|^\s*\*)[^\n]*(?<![\w./-])(?:TODO|FIXME|XXX|HACK)(?![\w./-])/;

export function linhaDe(texto, indice) {
  let n = 1;
  for (let i = 0; i < indice; i++) if (texto.charCodeAt(i) === 10) n++;
  return n;
}

/** Executa um programa curto (sem shell) e devolve { ok, codigo, saida }, ou null se o programa não existe. */
export function rodarFerramenta(exe, args, { env, cwd, tempoMs = 15000 } = {}) {
  const r = spawnSync(exe, args, { env, cwd, encoding: 'utf8', windowsHide: true, timeout: tempoMs });
  if (r.error) return null;
  return { ok: r.status === 0, codigo: r.status, saida: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

const sondados = new Map();
/** Primeiro executável da lista que responde com sucesso aos argumentos de versão; null se nenhum. Guardado por processo. */
export function primeiroExecutavel(nomes, argsDeVersao = ['--version']) {
  const chave = `${nomes.join('|')}::${argsDeVersao.join(' ')}`;
  if (!sondados.has(chave)) {
    let achado = null;
    for (const nome of nomes) {
      const r = rodarFerramenta(nome, argsDeVersao, { tempoMs: 10000 });
      if (r?.ok) {
        achado = nome;
        break;
      }
    }
    sondados.set(chave, achado);
  }
  return sondados.get(chave);
}
