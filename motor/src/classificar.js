// Leitura da saída de uma execução para distinguir falha de comportamento de falha de carga ou de ambiente.
// São heurísticas de texto: procuram sinais claros de que um arquivo nem chegou a ser carregado.
// Os padrões de cada ecossistema ficam no adaptador dele (sinaisDeCarga e sinaisDeFalhaDeAmbiente).
// Um erro como ReferenceError ou TypeError NÃO está nas listas de propósito: um defeito introduzido que
// faz o código chamar algo inexistente pode ser uma detecção legítima, não um defeito inválido.
// Dentro de cada lista, a ordem é a prioridade do trecho citado no relatório (o mais informativo primeiro).
import { ADAPTADORES, adaptadorDoArquivo } from './ecossistemas/index.js';

/** Linhas que casam com algum sinal, na ordem de prioridade dos sinais. */
function linhasComSinal(saida, sinais) {
  const linhas = saida
    .split('\n')
    .map((l) => l.replace(/\r$/, '').trim())
    .filter((l) => l !== '');
  const achadas = [];
  for (const re of sinais) {
    for (const linha of linhas) if (re.test(linha) && !achadas.includes(linha)) achadas.push(linha);
  }
  return achadas;
}

function encurtar(linha) {
  return linha.length > 200 ? `${linha.slice(0, 197)}...` : linha;
}

/**
 * Um defeito introduzido é "inválido" quando a execução falhou por não conseguir carregar o código
 * (erro de sintaxe, módulo não encontrado, erro de coleta) e esse sinal NÃO já aparecia na execução
 * base, que passou. Devolve o trecho que justificou, ou null se não há sinal claro.
 * Os sinais vêm do adaptador do ecossistema do arquivo alterado.
 * Limite: se o próprio teste imprime esse tipo de mensagem também na base, o sinal é ignorado.
 */
export function trechoDeDefeitoInvalido(saidaDoMutante, saidaDaBase, arquivo, adaptadores = ADAPTADORES) {
  const sinais = adaptadorDoArquivo(arquivo, adaptadores)?.sinaisDeCarga ?? [];
  const naBase = new Set(linhasComSinal(saidaDaBase ?? '', sinais));
  const novas = linhasComSinal(saidaDoMutante, sinais).filter((l) => !naBase.has(l));
  return novas.length > 0 ? encurtar(novas[0]) : null;
}

/**
 * Falha de ambiente na execução principal: o projeto não carregou por falta de módulo ou dependência,
 * antes de qualquer asserção. Devolve o trecho que justificou, ou null.
 */
export function trechoDeFalhaDeAmbiente(saida, adaptadores = ADAPTADORES) {
  const sinais = adaptadores.flatMap((a) => a.sinaisDeFalhaDeAmbiente);
  const achadas = linhasComSinal(saida ?? '', sinais);
  return achadas.length > 0 ? encurtar(achadas[0]) : null;
}
