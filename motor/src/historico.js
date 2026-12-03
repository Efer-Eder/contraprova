// Histórico entre execuções do "verificar": uma linha JSON por execução, em <saída>/historico.jsonl (por padrão
// .contraprova/historico.jsonl no projeto). Serve para ver a evolução (a decisão mudou? lacunas novas ou resolvidas?).
// É um arquivo comum: o agente pode editá-lo ou apagá-lo, então NÃO é prova de nada e nunca muda a decisão.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { POLITICA_PADRAO } from './decidir.js';
import { suspeitasContadas } from './comparar.js';

export const NOME_DO_HISTORICO = 'historico.jsonl';
export const VERSAO_DO_HISTORICO = 1;
export const AVISO_DO_HISTORICO =
  'O histórico é um arquivo comum na pasta de saída: o agente (ou qualquer pessoa) pode editá-lo ou apagá-lo. ' +
  'Ele mostra a evolução entre execuções e não é prova de nada. Cada linha guarda o sha256 da anterior, o que só ajuda a notar uma edição acidental: quem reescrever o arquivo inteiro refaz a cadeia.';
const LIMITE_DE_LACUNAS = 50;

const sha256 = (texto) => createHash('sha256').update(texto).digest('hex');

export function caminhoDoHistorico(dirSaida) {
  return path.join(dirSaida, NOME_DO_HISTORICO);
}

/** Lê o histórico: as linhas válidas, quantas estavam inválidas e se a cadeia de sha256 está íntegra. */
export function lerHistorico(dirSaida) {
  const arquivo = caminhoDoHistorico(dirSaida);
  let texto;
  try {
    texto = fs.readFileSync(arquivo, 'utf8');
  } catch {
    return { arquivo, existe: false, linhas: [], invalidas: 0, cadeiaQuebrada: false, ultimaLinha: null };
  }
  const brutas = texto.split('\n').filter((l) => l.trim() !== '');
  const linhas = [];
  let invalidas = 0;
  let cadeiaQuebrada = false;
  let anteriorBruta = null;
  for (const bruta of brutas) {
    let obj;
    try {
      obj = JSON.parse(bruta);
    } catch {
      invalidas += 1;
      continue;
    }
    if (obj === null || typeof obj !== 'object' || obj.v !== VERSAO_DO_HISTORICO) {
      invalidas += 1;
      continue;
    }
    if (anteriorBruta !== null && obj.anteriorSha256 !== sha256(anteriorBruta)) cadeiaQuebrada = true;
    linhas.push(obj);
    anteriorBruta = bruta;
  }
  return { arquivo, existe: true, linhas, invalidas, cadeiaQuebrada, ultimaLinha: anteriorBruta };
}

const chaveDaLacuna = (m) => `${m.unidade && m.unidade !== '.' && !m.arquivo.startsWith(`${m.unidade}/`) ? `${m.unidade}/` : ''}${m.arquivo}:${m.linha} (${m.troca})`;

/** O que fica no histórico de uma execução: decisão, contagens e lacunas. Sem trechos de código além do identificador da lacuna. */
export function resumirExecucao(j) {
  const s = j.prova?.executada ? j.prova.resumo : null;
  const lacunas = j.prova?.executada ? (j.prova.mutantes ?? []).filter((m) => m.resultado === 'não detectado').map(chaveDaLacuna).sort() : null;
  const classes = j.esteira?.classes ?? null;
  return {
    v: VERSAO_DO_HISTORICO,
    geradoEm: j.geradoEm,
    projeto: j.projeto.nome,
    comando: j.comando,
    versaoDoMotor: j.motor.versao,
    versaoDaPolitica: POLITICA_PADRAO.versao,
    commit: j.ambiente.git.commit ?? null,
    arvoreSuja: j.ambiente.git.arvoreSuja ?? null,
    base: j.opcoes?.base ?? null,
    baseCommit: j.baseEscolhida?.commit ?? null,
    decisao: j.decisao,
    ciclo: j.ciclo ? { numero: j.ciclo.verificacoes.at(-1).numero, maximo: j.ciclo.maximoDeCiclos, parada: j.ciclo.parada?.motivo ?? null } : null,
    contagens: {
      testesExecutados: (j.execucoes ?? []).filter((e) => e.tipo === 'testes').length,
      provaExecutada: Boolean(j.prova?.executada),
      defeitosValidos: s?.validos ?? null,
      defeitosDetectados: s?.detectados ?? null,
      defeitosNaoDetectados: s?.naoDetectados ?? null,
      defeitosPorTempoEsgotado: s?.tempoEsgotado ?? null,
      suspeitasDaComparacao: j.comparacao?.ok ? suspeitasContadas(j.comparacao).length : null,
      suspeitasIndependentes: j.independentes?.suspeitas ?? null,
      esteira: classes,
      sinais: j.investigacao?.sinais?.total ?? null,
    },
    lacunas: lacunas ? lacunas.slice(0, LIMITE_DE_LACUNAS) : null,
    lacunasTotal: lacunas ? lacunas.length : null,
  };
}

function diferencas(antes, depois) {
  const campos = {};
  const nomes = new Set([...Object.keys(antes ?? {}), ...Object.keys(depois ?? {})]);
  for (const k of nomes) {
    const a = antes?.[k] ?? null;
    const d = depois?.[k] ?? null;
    if (k === 'esteira') {
      const sub = diferencas(a, d);
      for (const [kk, v] of Object.entries(sub)) campos[`esteira.${kk}`] = v;
    } else if (JSON.stringify(a) !== JSON.stringify(d)) campos[k] = { antes: a, depois: d };
  }
  return campos;
}

/** Compara esta execução com a anterior do mesmo projeto, ou diz que é a primeira. */
export function compararComAnterior(atual, lido) {
  const anteriores = lido.linhas.filter((l) => l.projeto === atual.projeto && l.comando === atual.comando);
  const base = {
    ativo: true,
    arquivo: NOME_DO_HISTORICO,
    aviso: AVISO_DO_HISTORICO,
    linhasAnteriores: anteriores.length,
    linhasInvalidas: lido.invalidas,
    cadeiaQuebrada: lido.cadeiaQuebrada,
  };
  if (anteriores.length === 0) return { ...base, primeiraExecucao: true };
  const ant = anteriores[anteriores.length - 1];
  const comparaveis = Array.isArray(ant.lacunas) && Array.isArray(atual.lacunas);
  const lacunasAntes = new Set(ant.lacunas ?? []);
  const lacunasDepois = new Set(atual.lacunas ?? []);
  return {
    ...base,
    primeiraExecucao: false,
    anterior: { geradoEm: ant.geradoEm, commit: ant.commit, decisao: ant.decisao, versaoDaPolitica: ant.versaoDaPolitica, versaoDoMotor: ant.versaoDoMotor },
    decisaoMudou: ant.decisao !== atual.decisao,
    politicaMudou: ant.versaoDaPolitica !== atual.versaoDaPolitica,
    lacunasComparaveis: comparaveis,
    lacunasNovas: comparaveis ? [...lacunasDepois].filter((x) => !lacunasAntes.has(x)) : [],
    lacunasResolvidas: comparaveis ? [...lacunasAntes].filter((x) => !lacunasDepois.has(x)) : [],
    motivoSemLacunas: comparaveis ? null : 'a prova de eficácia não rodou em uma das duas execuções (ou a lista foi cortada), então as lacunas não são comparáveis',
    contagensQueMudaram: diferencas(ant.contagens, atual.contagens),
  };
}

/** Acrescenta a linha desta execução (com os hashes do relatório já gravado) ao histórico. Devolve { ok } ou { ok: false, erro }. */
export function acrescentarAoHistorico(dirSaida, resumo, lido, hashes) {
  try {
    const linha = JSON.stringify({ ...resumo, relatorioJsonSha256: hashes.json, relatorioMdSha256: hashes.md, anteriorSha256: lido.ultimaLinha === null ? null : sha256(lido.ultimaLinha) });
    fs.mkdirSync(dirSaida, { recursive: true });
    const arquivo = caminhoDoHistorico(dirSaida);
    const precisaDeQuebra = lido.existe && fs.statSync(arquivo).size > 0 && !fs.readFileSync(arquivo, 'utf8').endsWith('\n');
    fs.appendFileSync(arquivo, `${precisaDeQuebra ? '\n' : ''}${linha}\n`, 'utf8');
    return { ok: true };
  } catch (e) {
    return { ok: false, erro: e.message };
  }
}
