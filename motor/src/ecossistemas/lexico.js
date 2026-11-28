/**
 * Mascarador genérico de comentários e textos (strings), guiado pelas regras léxicas de cada
 * ecossistema. Troca o conteúdo por espaços, preservando o tamanho e as quebras de linha, para que
 * as buscas por regex só enxerguem código. Heurística: não entende literais de regex.
 *
 * @typedef {object} TextoDoLexico
 * @property {string} delimitador Caractere que abre e fecha o texto.
 * @property {boolean} [multilinha] O texto pode atravessar quebras de linha (padrão: não).
 * @property {boolean} [escape] A barra invertida escapa o caractere seguinte (padrão: sim).
 *
 * @typedef {object} Lexico
 * @property {string[]} [comentarioDeLinha] Marcadores de comentário até o fim da linha ("//", "#").
 * @property {Array<[string, string]>} [comentarioDeBloco] Pares de abertura e fecho (por exemplo barra-asterisco e asterisco-barra).
 * @property {string[]} [textosTriplos] Delimitadores de texto de três caracteres, como as aspas triplas do Python.
 * @property {TextoDoLexico[]} [textos] Textos entre delimitadores simples.
 */

/**
 * @param {string} texto
 * @param {Lexico} lexico
 * @returns {string} O mesmo texto, com comentários e conteúdo de textos trocados por espaços.
 */
export function mascarar(texto, lexico) {
  const linha = lexico.comentarioDeLinha ?? [];
  const bloco = lexico.comentarioDeBloco ?? [];
  const triplos = lexico.textosTriplos ?? [];
  const textos = lexico.textos ?? [];
  const saida = texto.split('');
  const n = texto.length;
  const apagar = (k) => {
    if (saida[k] !== '\n' && saida[k] !== '\r') saida[k] = ' ';
  };
  let i = 0;
  while (i < n) {
    const marcaDeLinha = linha.find((m) => texto.startsWith(m, i));
    if (marcaDeLinha) {
      while (i < n && texto[i] !== '\n') apagar(i++);
      continue;
    }
    const par = bloco.find(([abre]) => texto.startsWith(abre, i));
    if (par) {
      const [abre, fecha] = par;
      for (let k = 0; k < abre.length; k++) apagar(i++);
      while (i < n && !texto.startsWith(fecha, i)) apagar(i++);
      if (i < n) for (let k = 0; k < fecha.length; k++) apagar(i++);
      continue;
    }
    const triplo = triplos.find((t) => texto.startsWith(t, i));
    if (triplo) {
      i += 3;
      while (i < n && !texto.startsWith(triplo, i)) apagar(i++);
      i += 3;
      continue;
    }
    const c = texto[i];
    const regra = textos.find((t) => t.delimitador === c);
    if (regra) {
      const comEscape = regra.escape !== false;
      i++;
      while (i < n && texto[i] !== c) {
        if (comEscape && texto[i] === '\\') {
          apagar(i++);
          if (i < n) apagar(i++);
          continue;
        }
        if (texto[i] === '\n' && !regra.multilinha) break;
        apagar(i++);
      }
      if (i < n && texto[i] === c) i++;
      continue;
    }
    i++;
  }
  return saida.join('');
}
