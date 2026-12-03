import path from 'node:path';
import { lerTexto } from './util.js';
import { ADAPTADORES, adaptadorDoArquivo, mascarar } from './ecossistemas/index.js';

// Procura sinais de implementação incompleta ou simulada em código que não é de teste.
// É heurística textual: cada achado é uma hipótese a investigar, nunca uma condenação,
// e nenhum achado muda a decisão. As regras de cada linguagem ficam no adaptador (campo "sinais").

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

/** Todos os sinais, sem o limite de itens do relatório (o cruzamento com a prova e com os testes precisa da lista inteira). */
export function coletarSinais(dir, arquivos, adaptadores = ADAPTADORES) {
  const todos = [];
  const totais = Object.fromEntries(ORDEM.map((t) => [t, 0]));
  for (const rel of arquivos) {
    const adaptador = adaptadorDoArquivo(rel, adaptadores);
    if (!adaptador?.sinais || adaptador.ehArquivoDeTeste(rel) || DIRS_DE_APOIO.test(rel) || adaptador.excluirDosSinais?.(rel)) continue;
    const raw = lerTexto(path.join(dir, ...rel.split('/')));
    if (raw === null || raw.length > TAMANHO_MAXIMO) continue;
    const texto = raw.replace(/\r\n/g, '\n');
    const mascarado = mascarar(texto, adaptador.lexico);
    const vistos = new Set();
    const achados = adaptador.sinais(texto, mascarado).filter((a) => {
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
  return { todos, totais };
}

/** Recebe a lista de arquivos (caminhos relativos já sem as pastas ignoradas) e devolve os sinais. */
export function procurarSinais(dir, arquivos, adaptadores = ADAPTADORES) {
  const { todos, totais } = coletarSinais(dir, arquivos, adaptadores);
  const porArquivo = new Map();
  const itens = [];
  for (const a of todos) {
    const chave = `${a.tipo}:${a.arquivo}`;
    const n = porArquivo.get(chave) ?? 0;
    if (n >= LIMITE_POR_ARQUIVO || itens.length >= LIMITE_DE_ITENS) continue;
    porArquivo.set(chave, n + 1);
    itens.push(a);
  }
  const comSinais = adaptadores.filter((a) => a.sinais);
  return {
    natureza: 'hipóteses a investigar por heurística textual, não verificadas e sem efeito na decisão',
    total: todos.length,
    totais,
    itens,
    omitidos: todos.length - itens.length,
    limites: [
      `Só os primeiros ${LIMITE_DE_ITENS} sinais são listados, no máximo ${LIMITE_POR_ARQUIVO} por tipo em cada arquivo; os totais contam todos.`,
      `Só arquivos de ecossistemas com adaptador (${comSinais.map((a) => a.nome).join(', ')}) que não são de teste, fora das pastas ignoradas, de mocks e de exemplos.`,
      ...comSinais.flatMap((a) => a.limitesDosSinais ?? []),
      'O marcador TODO e as demais palavras só contam como palavra isolada (sem letra, dígito, ponto, barra ou hífen colados, então a máscara "XX.XXX.XXX/XXXX-XX" não conta) e são procurados em linhas de comentário e em texto: um texto que imite um comentário gera falso positivo.',
    ],
  };
}
