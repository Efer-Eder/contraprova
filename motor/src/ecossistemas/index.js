// Registro dos adaptadores por ecossistema. Para incluir uma linguagem nova: crie UM arquivo nesta
// pasta que exporte um objeto com a interface abaixo e registre-o na lista ADAPTADORES. O núcleo do
// motor (investigar, provar, sinais, classificar, comparar, decidir, relatório, cli) só fala com
// esta interface. Os adaptadores não importam o núcleo (util.js e os demais): a dependência vai em
// uma direção só.
import node from './node.js';
import python from './python.js';
import go from './go.js';
import generico, { reconhecerPeloNome } from './generico.js';
import { mascarar } from './lexico.js';

export { generico as GENERICO, reconhecerPeloNome, mascarar };

/**
 * @typedef {object} Capacidades O que o adaptador sabe fazer (o relatório diz o que ficou sem verificação com base nisto).
 * @property {boolean} inventario Conta testes, ignorados e asserções.
 * @property {boolean} execucao Sabe qual comando de teste rodar.
 * @property {boolean} prova Tem operadores de mutação validados para a linguagem.
 * @property {boolean} validacaoDeSintaxe Confere se o arquivo mutado ainda é sintaticamente válido, sem rodar a suíte.
 * @property {boolean} sinais Procura sinais de implementação incompleta ou simulada.
 * @property {boolean} comparacao Analisa testes de duas versões para achar enfraquecimento.
 *
 * @typedef {object} Deteccao
 * @property {string[]} marcadores Arquivos que levaram ao reconhecimento (por exemplo "package.json").
 * @property {string[]} observacoes Observações sobre o projeto neste ecossistema.
 * @property {object} [detalhes] Dados próprios do adaptador, repassados a comandoDeTeste.
 *
 * @typedef {object} ComandoDeTeste
 * @property {string|null} comando Comando a executar, ou null quando não há.
 * @property {string} [origem] De onde o comando saiu (quando há comando).
 * @property {string} [observacao] Por que não há comando (quando não há).
 *
 * @typedef {object} RegraDeMutacao
 * @property {RegExp} re Padrão global procurado no código já mascarado.
 * @property {string} para Texto que substitui o trecho encontrado.
 *
 * @typedef {object} Adaptador
 * @property {string} id Identificador estável, em minúsculas ("node").
 * @property {string} nome Nome para o relatório ("Node.js").
 * @property {string[]} extensoes Extensões de código-fonte do ecossistema, com ponto (".js").
 * @property {string[]} pastasIgnoradas Pastas de dependências e de build próprias (as genéricas ficam no núcleo).
 * @property {(dir: string, arquivos: string[]) => Deteccao|null} detectar `null` quando o projeto não é deste ecossistema.
 * @property {(dir: string, deteccao: Deteccao) => ComandoDeTeste} comandoDeTeste
 * @property {(rel: string) => boolean} ehArquivoDeTeste
 * @property {import('./lexico.js').Lexico} lexico Regras para mascarar comentários e textos.
 * @property {(texto: string) => {testes: number, ignorados: number, assercoes: number}} analisarArquivoDeTeste
 * @property {RegraDeMutacao[]} mutacoes Trocas validadas para a linguagem (vazio: o adaptador não muta).
 * @property {(arquivoAbs: string, opcoes?: {env?: object}) => ({valido: true}|{valido: false, trecho: string}|null)} [validarSintaxe] `null`: não sabe validar este arquivo ou a ferramenta não existe.
 * @property {RegExp[]} sinaisDeCarga Padrões de "o código nem carregou", em ordem de prioridade.
 * @property {RegExp[]} sinaisDeFalhaDeAmbiente Padrões de "faltam dependências do projeto", em ordem de prioridade.
 * @property {(saida: string) => number|null} contarTestesExecutados `null` quando não souber.
 * @property {(dir: string) => string[]} pastasDeFonte Pastas da raiz onde o código de produção mora ("." quer dizer o projeto inteiro).
 * @property {(raw: string, mascarado: string) => Array<{tipo: string, linha: number}>} [sinais] Implementação incompleta ou simulada.
 * @property {Capacidades} capacidades
 * @property {(deteccao: Deteccao|null) => string[]} fichasDeTeste Trechos que identificam uma linha de workflow como execução de testes.
 * @property {(comando: string, dir: string) => {comando: string, origem?: string}} [ajustarComando] Ajuste na hora de executar (por exemplo, escolher o executável certo).
 * @property {(arquivoRel: string) => boolean} [excluirDaMutacao] Arquivos do ecossistema que não recebem defeitos (configuração, declarações, gerados).
 * @property {(arquivoRel: string) => boolean} [excluirDosSinais] Arquivos do ecossistema que a busca de sinais ignora.
 * @property {(origem: string, copia: string) => string[]} [prepararCopia] Liga à cópia da prova o que ela precisa do projeto original; devolve as ligações criadas (links), que são removidas antes de apagar a cópia.
 * @property {string[]} [limitesDosSinais] Limites da busca de sinais neste ecossistema, para o relatório.
 * @property {(saida: string, comando: string) => string|null} [ferramentaAusente] Nome da ferramenta de teste ausente, se a saída mostra isso.
 * @property {string} [imagemDeConteiner] Imagem oficial, fixada por digest, em que o modo --isolamento conteiner roda este ecossistema. O motor nunca a baixa.
 * @property {{permitidas: string[], definidas: Object<string,string>, removidas: string[]}} [ambiente] Variáveis de ambiente que o ecossistema pede para repassar, fixar ou remover.
 */

/** Ordem fixa e documentada: é a ordem de preferência do comando de teste quando vários adaptadores reconhecem a raiz. */
export const ADAPTADORES = [node, python, go];

const CAMPOS_OBRIGATORIOS = {
  id: 'string',
  nome: 'string',
  extensoes: 'array',
  pastasIgnoradas: 'array',
  detectar: 'function',
  comandoDeTeste: 'function',
  ehArquivoDeTeste: 'function',
  lexico: 'object',
  analisarArquivoDeTeste: 'function',
  mutacoes: 'array',
  sinaisDeCarga: 'array',
  sinaisDeFalhaDeAmbiente: 'array',
  contarTestesExecutados: 'function',
  pastasDeFonte: 'function',
  fichasDeTeste: 'function',
  capacidades: 'object',
};
const CAMPOS_OPCIONAIS = {
  validarSintaxe: 'function',
  sinais: 'function',
  ajustarComando: 'function',
  prepararCopia: 'function',
  excluirDaMutacao: 'function',
  excluirDosSinais: 'function',
  ferramentaAusente: 'function',
  ambiente: 'object',
  imagemDeConteiner: 'string',
};
const CAPACIDADES = ['inventario', 'execucao', 'prova', 'validacaoDeSintaxe', 'sinais', 'comparacao'];

const tipoDe = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v);

/** Confere o contrato de um adaptador. Devolve a lista de problemas (vazia quando está tudo certo). */
export function validarAdaptador(a) {
  const problemas = [];
  for (const [campo, tipo] of Object.entries(CAMPOS_OBRIGATORIOS)) {
    if (tipoDe(a[campo]) !== tipo) problemas.push(`campo "${campo}" deveria ser ${tipo}, é ${tipoDe(a[campo])}`);
  }
  for (const [campo, tipo] of Object.entries(CAMPOS_OPCIONAIS)) {
    if (a[campo] !== undefined && tipoDe(a[campo]) !== tipo) problemas.push(`campo opcional "${campo}" deveria ser ${tipo}`);
  }
  if (a.capacidades && typeof a.capacidades === 'object') {
    for (const c of CAPACIDADES) if (typeof a.capacidades[c] !== 'boolean') problemas.push(`capacidade "${c}" deveria ser booleana`);
  }
  if (Array.isArray(a.extensoes) && a.extensoes.some((e) => typeof e !== 'string' || !e.startsWith('.'))) {
    problemas.push('extensoes devem ser textos que começam com ponto');
  }
  if (Array.isArray(a.mutacoes) && a.mutacoes.some((r) => !(r?.re instanceof RegExp) || !r.re.global || typeof r.para !== 'string')) {
    problemas.push('cada regra de mutação precisa de "re" (RegExp global) e "para" (texto)');
  }
  if (a.capacidades?.prova === true && a.mutacoes?.length === 0) problemas.push('declara a capacidade "prova" sem regras de mutação');
  if (a.capacidades?.sinais === true && typeof a.sinais !== 'function') problemas.push('declara a capacidade "sinais" sem a função "sinais"');
  if (a.capacidades?.validacaoDeSintaxe === true && typeof a.validarSintaxe !== 'function') {
    problemas.push('declara a capacidade "validacaoDeSintaxe" sem a função "validarSintaxe"');
  }
  return problemas;
}

export function adaptadorPorId(id) {
  return [...ADAPTADORES, generico].find((a) => a.id === id) ?? null;
}

/** Adaptador cuja extensão casa com o arquivo (o primeiro da lista), ou null. */
export function adaptadorDoArquivo(rel, adaptadores = ADAPTADORES) {
  const base = rel.slice(rel.lastIndexOf('/') + 1);
  const ponto = base.lastIndexOf('.');
  if (ponto < 0) return null;
  const ext = base.slice(ponto).toLowerCase();
  return adaptadores.find((a) => a.extensoes.includes(ext)) ?? null;
}

export function ehArquivoDeTeste(rel, adaptadores = ADAPTADORES) {
  return adaptadores.some((a) => a.ehArquivoDeTeste(rel));
}

/** Tem extensão de código de algum dos adaptadores. */
export function ehCodigoReconhecido(rel, adaptadores = ADAPTADORES) {
  return adaptadorDoArquivo(rel, adaptadores) !== null;
}

/** Pastas de dependências e de build próprias de todos os adaptadores. */
export function pastasIgnoradasDosAdaptadores() {
  return ADAPTADORES.flatMap((a) => a.pastasIgnoradas);
}

/**
 * Variáveis de ambiente pedidas pelos adaptadores: nomes repassados, valores fixados e nomes removidos.
 * Vale para todos os adaptadores registrados, não só os reconhecidos no projeto.
 */
export function ambienteDosAdaptadores() {
  const permitidas = [];
  const definidas = {};
  const removidas = [];
  for (const a of ADAPTADORES) {
    permitidas.push(...(a.ambiente?.permitidas ?? []));
    Object.assign(definidas, a.ambiente?.definidas ?? {});
    removidas.push(...(a.ambiente?.removidas ?? []));
  }
  return { permitidas, definidas, removidas };
}

/**
 * Pergunta a cada adaptador, na ordem fixa, se reconhece a raiz do projeto.
 * @returns {Array<{ adaptador: Adaptador, deteccao: Deteccao }>}
 */
export function detectarEcossistemas(dir, arquivos) {
  const achados = [];
  for (const adaptador of ADAPTADORES) {
    const deteccao = adaptador.detectar(dir, arquivos);
    if (deteccao) achados.push({ adaptador, deteccao });
  }
  return achados;
}
