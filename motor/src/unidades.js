// Descoberta de unidades de monorepo e plano de execução por unidade e por ecossistema.
// Unidade: subpasta (até 3 níveis, fora das ignoradas) com marcador próprio de projeto. Cada arquivo
// pertence a uma só unidade, a mais profunda que o contém (ou à raiz). Cada ecossistema reconhecido numa
// unidade é uma unidade de execução: roda a suíte dele, com o adaptador dele, no diretório da unidade.
import path from 'node:path';
import { ehArquivoGerado, lerTexto } from './util.js';
import { ADAPTADORES, adaptadorDoArquivo } from './ecossistemas/index.js';
import { descobrirSemAdaptador } from './ecossistemas/generico.js';

const MARCADORES_DE_UNIDADE = new Set(['package.json', 'pyproject.toml', 'go.mod']);
const MARCADORES_DE_MONOREPO_NA_RAIZ = ['pnpm-workspace.yaml', 'go.work'];
const PROFUNDIDADE_MAXIMA = 3;

export const NOTA_DE_UNIDADE = 'executada separadamente por "verificar" e "provar" (com o comando de teste detectado, sem --comando)';

/** Dono de um arquivo: a unidade mais profunda que o contém, ou "." (a raiz). */
function criarDono(caminhos) {
  const ordenados = [...caminhos].sort((a, b) => b.length - a.length);
  return (rel) => ordenados.find((c) => rel.startsWith(`${c}/`)) ?? '.';
}

/** Arquivos de cada dono, com caminhos relativos à pasta do dono. A chave "." é a raiz. */
function arquivosPorDono(arquivos, caminhos) {
  const dono = criarDono(caminhos);
  const mapa = new Map([['.', []], ...caminhos.map((c) => [c, []])]);
  for (const rel of arquivos) {
    const d = dono(rel);
    mapa.get(d).push(d === '.' ? rel : rel.slice(d.length + 1));
  }
  return mapa;
}

const absDe = (dir, caminho) => (caminho === '.' ? dir : path.join(dir, ...caminho.split('/')));

function achar(dir, arquivos) {
  const pastas = new Map();
  for (const rel of arquivos) {
    const partes = rel.split('/');
    const nome = partes.at(-1);
    const profundidade = partes.length - 1;
    if (profundidade < 1 || profundidade > PROFUNDIDADE_MAXIMA || !MARCADORES_DE_UNIDADE.has(nome)) continue;
    const pasta = partes.slice(0, -1).join('/');
    if (!pastas.has(pasta)) pastas.set(pasta, []);
    pastas.get(pasta).push(nome);
  }
  return [...pastas].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * @param {string} dir Raiz do projeto.
 * @param {string[]} arquivos Caminhos relativos (com "/") já sem as pastas ignoradas.
 * @returns {{ marcadoresNaRaiz: string[], unidades: Array<object> }}
 */
export function descobrirUnidades(dir, arquivos) {
  const marcadoresNaRaiz = MARCADORES_DE_MONOREPO_NA_RAIZ.filter((m) => arquivos.includes(m));
  const pj = lerTexto(path.join(dir, 'package.json'));
  if (pj !== null) {
    try {
      if (JSON.parse(pj)?.workspaces) marcadoresNaRaiz.push('package.json (workspaces)');
    } catch {
      // package.json inválido já é observação do adaptador
    }
  }

  const achadas = achar(dir, arquivos);
  const donos = arquivosPorDono(arquivos, achadas.map(([pasta]) => pasta));
  const unidades = [];
  for (const [pasta, marcadores] of achadas) {
    const abs = absDe(dir, pasta);
    const ecossistemas = [];
    for (const adaptador of ADAPTADORES) {
      const deteccao = adaptador.detectar(abs, donos.get(pasta));
      if (!deteccao) continue;
      const c = adaptador.comandoDeTeste(abs, deteccao);
      ecossistemas.push({
        id: adaptador.id,
        nome: adaptador.nome,
        comandoDeTeste: c.comando === null ? null : { comando: c.comando, origem: c.origem },
      });
    }
    unidades.push({ caminho: pasta, marcadores: marcadores.sort(), ecossistemas, execucao: NOTA_DE_UNIDADE });
  }
  return { marcadoresNaRaiz, unidades };
}

const ZERO = () => ({ arquivosDeTeste: 0, testesEstimados: 0, testesIgnorados: 0, arquivosSemAssercao: 0 });

/**
 * Plano de execução: uma unidade de execução por (unidade, ecossistema reconhecido). Só executa a que tem
 * código-fonte do ecossistema (arquivo que não é de teste, nem gerado, nem de configuração) que ela mesma
 * possui; as demais ficam no plano como ignoradas, com o motivo, para o relatório declarar.
 * "porUnidade" diz se o projeto pede execução separada: há pelo menos uma unidade com código e ela não é
 * a única da raiz. Um projeto de uma unidade só (a raiz) segue com o comando único, como sempre foi.
 * @param {string} dir Raiz do projeto.
 * @param {string[]} arquivos Os mesmos de descobrirUnidades.
 * @param {{ unidades: Array<{caminho: string}> }} monorepo Resultado de descobrirUnidades.
 * @param {Array<{arquivo: string, testes: number, ignorados: number, semAssercao: boolean}>} inventario
 */
export function planejarExecucao(dir, arquivos, monorepo, inventario) {
  const caminhos = monorepo.unidades.map((u) => u.caminho);
  const dono = criarDono(caminhos);
  const donos = arquivosPorDono(arquivos, caminhos);
  const unidades = [];
  for (const [caminho, proprios] of donos) {
    const abs = absDe(dir, caminho);
    const aninhadas = caminhos.filter((c) => caminho === '.' || c.startsWith(`${caminho}/`)).filter((c) => c !== caminho);
    for (const adaptador of ADAPTADORES) {
      const deteccao = adaptador.detectar(abs, proprios);
      if (!deteccao) continue;
      const c = adaptador.comandoDeTeste(abs, deteccao);
      const doEcossistema = proprios.filter((a) => adaptadorDoArquivo(a) === adaptador);
      const arquivosDeCodigo = doEcossistema.filter((a) => !adaptador.ehArquivoDeTeste(a) && !adaptador.excluirDaMutacao?.(a) && !ehArquivoGerado(a)).length;
      const totais = ZERO();
      for (const a of inventario) {
        if (dono(a.arquivo) !== caminho || adaptadorDoArquivo(a.arquivo) !== adaptador) continue;
        totais.arquivosDeTeste += 1;
        totais.testesEstimados += a.testes;
        totais.testesIgnorados += a.ignorados;
        if (a.semAssercao) totais.arquivosSemAssercao += 1;
      }
      const executar = arquivosDeCodigo > 0;
      unidades.push({
        caminho,
        ecossistema: adaptador.id,
        nome: adaptador.nome,
        marcadores: deteccao.marcadores,
        comandoDeTeste: c.comando === null ? null : { comando: c.comando, origem: c.origem },
        observacao: c.comando === null ? (c.observacao ?? null) : null,
        arquivosDeCodigo,
        totais,
        aninhadas,
        executar,
        motivoSemExecucao: executar ? null : `sem código-fonte de ${adaptador.nome} próprio (${totais.arquivosDeTeste} arquivo(s) de teste): não há o que verificar, e a unidade não foi executada`,
      });
    }
  }
  // Ecossistemas reconhecidos só pelo nome (sem adaptador): com código-fonte próprio, entram no plano para que
  // nunca sejam ignorados em silêncio. Nada é inventado sobre eles: não há inventário nem prova.
  const semAdaptador = descobrirSemAdaptador(arquivos, PROFUNDIDADE_MAXIMA);
  const donoDeTodos = criarDono([...new Set([...caminhos, ...semAdaptador.map((s) => s.caminho)])].filter((c) => c !== '.'));
  const todos = [...new Set([...caminhos, ...semAdaptador.map((s) => s.caminho)])];
  for (const s of semAdaptador) {
    const arquivosDeCodigo = arquivos.filter((a) => donoDeTodos(a) === s.caminho && s.fontes.test(a) && !ehArquivoGerado(a)).length;
    const executar = arquivosDeCodigo > 0;
    unidades.push({
      caminho: s.caminho,
      ecossistema: s.id,
      nome: s.nome,
      marcadores: [s.marcador],
      comandoDeTeste: null,
      observacao: 'Sem adaptador para este ecossistema: declare o comando em "unidades" no contraprova.json para rodar pelo adaptador genérico (só o código de saída, nunca aprova).',
      arquivosDeCodigo,
      totais: ZERO(),
      aninhadas: todos.filter((c) => s.caminho === '.' || c.startsWith(`${s.caminho}/`)).filter((c) => c !== s.caminho),
      semAdaptador: true,
      executar,
      motivoSemExecucao: `sem código-fonte de ${s.nome} próprio: não há o que verificar, e a unidade não foi executada`,
    });
  }
  const comCodigo = unidades.filter((u) => u.executar);
  const porUnidade = comCodigo.length > 0 && !(comCodigo.length === 1 && comCodigo[0].caminho === '.');
  return { porUnidade, unidades };
}

/** Rótulo curto de uma unidade de execução para mensagens: "raiz (Node.js)" ou "packages/soma (Node.js)". */
export function rotuloDaUnidade(u) {
  return `${u.caminho === '.' ? 'raiz' : u.caminho} (${u.nome})`;
}

export { absDe as caminhoDaUnidade };
