// Descoberta de unidades de monorepo: subpastas (até 3 níveis, fora das ignoradas) com marcadores
// próprios de projeto. Só descobre e descreve; nada de uma unidade é executado separadamente nesta versão.
import path from 'node:path';
import { lerTexto } from './util.js';
import { ADAPTADORES } from './ecossistemas/index.js';

const MARCADORES_DE_UNIDADE = new Set(['package.json', 'pyproject.toml', 'go.mod']);
const MARCADORES_DE_MONOREPO_NA_RAIZ = ['pnpm-workspace.yaml', 'go.work'];
const PROFUNDIDADE_MAXIMA = 3;

export const NOTA_DE_UNIDADE = 'não executada separadamente nesta versão';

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

  const unidades = [];
  for (const [pasta, marcadores] of [...pastas].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const prefixo = `${pasta}/`;
    const doBloco = arquivos.filter((a) => a.startsWith(prefixo)).map((a) => a.slice(prefixo.length));
    const abs = path.join(dir, ...pasta.split('/'));
    const ecossistemas = [];
    for (const adaptador of ADAPTADORES) {
      const deteccao = adaptador.detectar(abs, doBloco);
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
