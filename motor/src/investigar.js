import fs from 'node:fs';
import path from 'node:path';
import { DIRS_FORA_DO_INVENTARIO, ehArquivoGerado, lerTexto, listarArquivos } from './util.js';
import { infoGit } from './git.js';
import { procurarSinais } from './sinais.js';
import {
  ADAPTADORES,
  adaptadorDoArquivo,
  adaptadorPorId,
  detectarEcossistemas,
  mascarar,
  reconhecerPeloNome,
} from './ecossistemas/index.js';
import { descobrirUnidades, planejarExecucao } from './unidades.js';

/**
 * Analisa um arquivo de teste com o adaptador do ecossistema dele.
 * Compatibilidade: com a bandeira "python" escolhe o adaptador do Python, senão o do Node.js.
 * O núcleo usa analisarArquivo(rel, texto).
 */
export function analisarArquivoDeTeste(texto, python) {
  return adaptadorPorId(python ? 'python' : 'node').analisarArquivoDeTeste(texto);
}

/** Analisa um arquivo de teste pelo adaptador da extensão dele; zeros se nenhum adaptador o conhece. */
export function analisarArquivo(rel, texto, adaptadores = ADAPTADORES) {
  const adaptador = adaptadorDoArquivo(rel, adaptadores);
  return adaptador ? adaptador.analisarArquivoDeTeste(texto) : { testes: 0, ignorados: 0, assercoes: 0 };
}

export { mascarar };

/** Detalhes do Node.js e do Python que o relatório sempre trouxe, mesmo quando o ecossistema não foi reconhecido. */
const DETALHES_VAZIOS = {
  node: { temPackageJson: false, scriptDeTeste: null, placeholder: false },
  python: { marcadores: [], arquivosDeTeste: [] },
};

/** Investigação estática: não executa nada do projeto. */
export function investigar(dir) {
  const observacoes = [];
  const arquivos = listarArquivos(dir, DIRS_FORA_DO_INVENTARIO);
  const todos = new Set(listarArquivos(dir));

  const reconhecidos = detectarEcossistemas(dir, arquivos);
  const ecossistemas = reconhecidos.map((r) => r.adaptador.id);
  for (const r of reconhecidos) observacoes.push(...r.deteccao.observacoes);

  // Comando de teste: o do primeiro adaptador reconhecido (ordem fixa) que tem um. As observações de
  // quem não tem comando entram no relatório de qualquer forma.
  let comandoDeTeste = null;
  let ecossistemaDoComando = null;
  const ecossistemasDetalhados = reconhecidos.map(({ adaptador, deteccao }) => {
    const c = adaptador.comandoDeTeste(dir, deteccao);
    if (c.comando === null && c.observacao) observacoes.push(c.observacao);
    if (c.comando !== null && !comandoDeTeste) {
      comandoDeTeste = { comando: c.comando, origem: c.origem };
      ecossistemaDoComando = adaptador.id;
    }
    return {
      id: adaptador.id,
      nome: adaptador.nome,
      marcadores: deteccao.marcadores,
      comandoDeTeste: c.comando === null ? null : { comando: c.comando, origem: c.origem },
      capacidades: adaptador.capacidades,
      // Arquivos de código-fonte (não de teste, não gerados) do ecossistema: sem eles, não há o que afirmar sobre ele.
      arquivosDeCodigo: arquivos.filter((a) => adaptadorDoArquivo(a) === adaptador && !adaptador.ehArquivoDeTeste(a) && !adaptador.excluirDaMutacao?.(a) && !ehArquivoGerado(a)).length,
    };
  });

  const inventario = [];
  for (const rel of arquivos) {
    const adaptador = adaptadorDoArquivo(rel);
    if (!adaptador?.ehArquivoDeTeste(rel)) continue;
    const texto = lerTexto(path.join(dir, rel));
    if (texto === null) continue;
    const a = adaptador.analisarArquivoDeTeste(texto);
    inventario.push({
      arquivo: rel,
      testes: a.testes,
      ignorados: a.ignorados,
      assercoes: a.assercoes,
      semAssercao: a.testes > 0 && a.assercoes === 0,
    });
  }

  const workflows = [...todos].filter((a) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(a));
  const totais = {
    arquivosDeTeste: inventario.length,
    testesEstimados: inventario.reduce((s, a) => s + a.testes, 0),
    testesIgnorados: inventario.reduce((s, a) => s + a.ignorados, 0),
    arquivosSemAssercao: inventario.filter((a) => a.semAssercao).length,
  };

  const monorepo = descobrirUnidades(dir, arquivos);

  const detalhesDe = (id) => reconhecidos.find((r) => r.adaptador.id === id)?.deteccao.detalhes ?? DETALHES_VAZIOS[id];

  return {
    natureza: 'alegações e observações estáticas, não executado',
    ecossistemas,
    detalhesPorEcossistema: ecossistemasDetalhados,
    // Reconhecidos só pelo nome de um arquivo marcador, sem adaptador especializado: só execução genérica.
    reconhecidosPeloNome: reconhecerPeloNome(arquivos),
    monorepo,
    // Plano de execução por unidade e por ecossistema (executado por verificar e provar quando não há comando único).
    execucaoPorUnidade: planejarExecucao(dir, arquivos, monorepo, inventario),
    ecossistemaDoComando,
    // Campos que o relatório sempre teve para Node.js e Python.
    node: detalhesDe('node'),
    python: detalhesDe('python'),
    comandoDeTeste,
    inventario,
    totais,
    sinais: procurarSinais(dir, arquivos),
    workflows,
    git: infoGit(dir),
    observacoes,
    fichasDeTeste: [...new Set(reconhecidos.flatMap((r) => r.adaptador.fichasDeTeste(r.deteccao)))],
  };
}

export function diretorioValido(dir) {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}
