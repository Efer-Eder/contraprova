// Ciclo automatizado (R23, R24): verificar, chamar o agente da pessoa com o relatório, verificar de novo.
// Este módulo guarda só as regras puras (quando parar, o que mudou, o que entra no relatório). Quem executa é o cli.js.
// O Contraprova não impede o agente de editar nada: depois de cada rodada compara com a base e interrompe o ciclo
// se achar enfraquecimento. O ciclo nunca aprova por causa disso: na dúvida, inconclusivo.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { git } from './git.js';
import { suspeitasContadas } from './comparar.js';
import { resumirExecucao } from './historico.js';

export const PADRAO_DE_CICLOS = 3;
export const MAXIMO_DE_CICLOS = 10;
export const PADRAO_DO_TEMPO_DO_AGENTE_SEGUNDOS = 1800;
export const NOME_DA_PASTA_DO_CICLO = 'ciclo';

export const AVISO_DO_CICLO =
  'O agente roda na sua máquina, com as suas permissões e SEM isolamento: é o agente da pessoa, e a opção --isolamento só vale para o "verificar". ' +
  'Ele recebe o ambiente filtrado (só a lista permitida e os nomes declarados em "ambiente" no contraprova.json): se ele precisa de uma chave de API, declare o nome da variável lá ou use --herdar-ambiente. ' +
  'O Contraprova não impede o agente de editar nada. Depois de cada rodada compara com a base e interrompe o ciclo se achar enfraquecimento, mas isso é consultivo: quem impede é a trava do "iniciar" e a sua revisão.';

export const INSTRUCAO_PARA_O_AGENTE =
  'Corrija o código para que a verificação passe. Não apague, afrouxe nem ignore testes, asserções, critérios, configuração do Contraprova ou a esteira de publicação: o Contraprova compara com a base depois da sua rodada e interrompe o ciclo, com decisão inconclusiva, se achar enfraquecimento. Se não houver como corrigir, pare e explique.';

/** Enfraquecimentos que a comparação e a esteira apontam neste relatório: chave => descrição. */
export function enfraquecimentosDoRelatorio(json) {
  const mapa = new Map();
  for (const s of suspeitasContadas(json.comparacao)) mapa.set(`comparacao|${s.arquivo}|${s.descricao}`, { fonte: 'comparação com a base', arquivo: s.arquivo, descricao: s.descricao });
  for (const a of json.esteira?.achados ?? []) {
    if (a.classe === 'comprovado' && a.introduzido === true) mapa.set(`esteira|${a.arquivo ?? ''}|${a.mensagem}`, { fonte: 'esteira', arquivo: a.arquivo ?? null, descricao: a.mensagem });
  }
  return mapa;
}

/** Identifica "o mesmo resultado": decisão, motivos e lacunas da prova. Dois ciclos seguidos iguais não tiveram progresso. */
export function chaveDoResultado(json) {
  const r = resumirExecucao(json);
  return JSON.stringify({ decisao: json.decisao, motivos: [...new Set(json.motivos ?? [])].sort(), lacunas: r.lacunas ?? null });
}

/** O que mudou na árvore de trabalho: hash do HEAD, do diff e do conteúdo dos arquivos novos (sem a saída do próprio motor). */
export function instantaneoDaArvore(dir) {
  const head = git(dir, ['rev-parse', 'HEAD']);
  // O arquivo de alegações é a fala do agente, não trabalho no projeto: gravá-lo sozinho não conta como progresso.
  const diff = git(dir, ['diff', 'HEAD', '--binary', '--no-color', '--', '.', ':(exclude).contraprova', ':(exclude)contraprova-alegacao.json']);
  const novos = git(dir, ['ls-files', '--others', '--exclude-standard', '-z', '--', '.', ':(exclude).contraprova', ':(exclude)contraprova-alegacao.json']);
  if (!head.ok || !diff.ok || !novos.ok) return { ok: false, hash: null };
  const h = createHash('sha256');
  h.update(`${head.saida.trim()}\n${diff.saida}\n`);
  for (const rel of novos.saida.split('\0').filter(Boolean).sort()) {
    h.update(`novo:${rel}\n`);
    try {
      h.update(fs.readFileSync(path.join(dir, ...rel.split('/'))));
    } catch {
      h.update('ilegivel');
    }
  }
  return { ok: true, hash: h.digest('hex') };
}

/**
 * Decide, depois de uma verificação, se o ciclo para e por quê. Nunca aprova por enfraquecimento.
 * @param {object} p
 * @param {object} p.json Relatório da verificação que acabou de rodar.
 * @param {number} p.numero 0 para a verificação inicial; n depois da n-ésima chamada do agente.
 * @param {number} p.maximo Número máximo de chamadas do agente.
 * @param {object|null} p.anterior { chave, enfraquecimentos } da verificação anterior.
 * @param {object|null} p.agente Registro da última chamada do agente (null na verificação inicial).
 */
export function avaliarParada({ json, numero, maximo, anterior, agente }) {
  const atuais = enfraquecimentosDoRelatorio(json);
  const novos = [...atuais].filter(([k]) => !(anterior?.enfraquecimentos.has(k))).map(([, v]) => v);
  const chave = chaveDoResultado(json);
  const base = { chave, enfraquecimentos: atuais, novosEnfraquecimentos: novos };
  if (numero > 0 && novos.length > 0) {
    return { ...base, parar: true, motivo: 'enfraquecimento', forcarInconclusivo: true, descricao: `a rodada do agente introduziu ${novos.length} enfraquecimento(s) da verificação em relação à base (${novos.slice(0, 3).map((n) => `${n.arquivo ?? n.fonte}: ${n.descricao}`).join(' | ')}). O ciclo parou: o agente não pode passar afrouxando a verificação, e o resultado é inconclusivo.` };
  }
  if (json.decisao === 'aprovado') {
    return { ...base, parar: true, motivo: 'aprovado', forcarInconclusivo: false, descricao: numero === 0 ? 'a verificação inicial já aprovou: o agente não foi chamado' : `aprovado depois de ${numero} chamada(s) do agente` };
  }
  if (numero > 0 && agente && (agente.tempoEsgotado || agente.naoExecutavel || agente.erroDeExecucao)) {
    const porque = agente.tempoEsgotado ? 'passou do tempo limite e foi interrompido' : agente.naoExecutavel ? 'não existe ou não pôde ser iniciado' : `não pôde ser executado (${String(agente.erroDeExecucao).replace(/\.+$/, '')})`;
    return { ...base, parar: true, motivo: 'agente-falhou', forcarInconclusivo: false, descricao: `o comando do agente ${porque}; a decisão é a da verificação feita depois dele` };
  }
  if (numero > 0 && agente && agente.arvoreMudou === false) {
    return { ...base, parar: true, motivo: 'sem-progresso', forcarInconclusivo: false, descricao: 'o agente não alterou nenhum arquivo do projeto nesta rodada' };
  }
  if (numero > 0 && anterior && anterior.chave === chave) {
    return { ...base, parar: true, motivo: 'sem-progresso', forcarInconclusivo: false, descricao: 'o mesmo conjunto de motivos (decisão, motivos e lacunas da prova) apareceu em duas verificações seguidas' };
  }
  if (numero >= maximo) {
    return { ...base, parar: true, motivo: 'limite', forcarInconclusivo: false, descricao: `o limite de ${maximo} chamada(s) do agente foi atingido sem aprovação` };
  }
  return { ...base, parar: false, motivo: null, forcarInconclusivo: false, descricao: null };
}

/** Resumo de uma verificação para o relatório. */
export function registroDaVerificacao(json, numero, parada) {
  return {
    numero,
    decisao: json.decisao,
    codigoDeSaida: null,
    motivos: json.motivos ?? [],
    base: json.opcoes?.base ?? null,
    novosEnfraquecimentos: parada.novosEnfraquecimentos,
    geradoEm: json.geradoEm,
  };
}

/** Acrescenta o ciclo ao relatório e, quando o ciclo parou por enfraquecimento, nunca deixa a decisão final aprovada. */
export function aplicarAoRelatorio(json, estado, parada) {
  if (parada.parar && parada.forcarInconclusivo) {
    if (json.decisao === 'aprovado') json.decisao = 'inconclusivo';
    json.motivos = [...(json.motivos ?? []), `Ciclo interrompido: ${parada.descricao}`];
  } else if (parada.parar && parada.motivo !== 'aprovado') {
    json.motivos = [...(json.motivos ?? []), `Ciclo encerrado sem aprovação (${parada.motivo}): ${parada.descricao}.`];
  }
  const registro = registroDaVerificacao(json, estado.verificacoes.length, parada);
  registro.codigoDeSaida = { aprovado: 0, bloqueado: 1, inconclusivo: 2 }[json.decisao] ?? 2;
  estado.verificacoes.push(registro);
  const verificacoes = [...estado.verificacoes];
  json.ciclo = {
    agente: estado.agente,
    maximoDeCiclos: estado.maximo,
    tempoLimiteDoAgenteSegundos: estado.tempoLimiteDoAgenteSegundos,
    base: estado.base,
    verificacoes,
    agentes: estado.agentes,
    parada: parada.parar ? { motivo: parada.motivo, descricao: parada.descricao } : null,
    instrucaoParaOAgente: INSTRUCAO_PARA_O_AGENTE,
    aviso: AVISO_DO_CICLO,
  };
  return registro;
}

/** O JSON que o agente recebe por stdin: o relatório da verificação, com o bloco "ciclo". */
export function entradaDoAgente(json) {
  return JSON.stringify(json);
}
