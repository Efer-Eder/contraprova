// Critérios de aceitação executáveis: comandos escritos como especificação, no contraprova.json, que o motor
// executa de verdade. São independentes do código e dos testes que o agente escreveu, mas o arquivo é editável
// por quem edita o projeto (inclusive o agente): o relatório diz isso, e enfraquecer um critério em relação à
// base é suspeita (configuracao.js). Critério que falha bloqueia; critério que não pôde rodar é inconclusivo.
import { ADAPTADORES } from './ecossistemas/index.js';
import { trechoDeFalhaDeAmbiente } from './classificar.js';

export const AVISO_DOS_CRITERIOS =
  'Os critérios executáveis estão no contraprova.json, que o agente de IA também pode editar: eles só valem como especificação independente se quem os escreveu os revisou. O motor aponta como suspeita um critério removido ou afrouxado em relação à base, mas não impede a edição.';

// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;
const limpar = (t) => (t ?? '').replace(ANSI, '').replace(/\r\n/g, '\n');
const trecho = (t, n = 300) => {
  const s = limpar(t).trim();
  return s.length > n ? `...${s.slice(-n)}` : s;
};

/**
 * Avalia o resultado de uma execução contra o que o critério espera. Nunca aprova por falha de medição:
 * erro ao executar, tempo esgotado, comando inexistente, isolamento indisponível, falha de ambiente e saída truncada
 * (quando o critério olha o texto da saída) viram "nao-rodou", nunca "passou" nem "falhou".
 * @returns {{ situacao: 'passou'|'falhou'|'nao-rodou', motivo: string }}
 */
export function avaliarCriterio(criterio, { r = null, bloqueio = null } = {}) {
  const e = criterio.esperado;
  if (bloqueio) return { situacao: 'nao-rodou', motivo: `o isolamento pedido não estava disponível: ${String(bloqueio).replace(/\.+$/, '')}` };
  if (!r) return { situacao: 'nao-rodou', motivo: 'o comando não foi executado' };
  if (r.tempoEsgotado) return { situacao: 'nao-rodou', motivo: 'o tempo limite estourou' };
  if (r.erroDeExecucao) return { situacao: 'nao-rodou', motivo: `erro ao executar: ${String(r.erroDeExecucao).replace(/\.+$/, '')}` };
  if (r.naoExecutavel) return { situacao: 'nao-rodou', motivo: 'o comando não existe ou não pôde ser iniciado' };
  if (r.codigo === null || r.codigo === undefined) return { situacao: 'nao-rodou', motivo: 'o processo terminou sem código de saída' };

  const saida = limpar(r.saida);
  const falhas = [];
  if (e.codigo !== undefined && r.codigo !== e.codigo) falhas.push(`o código de saída foi ${r.codigo}, e o esperado era ${e.codigo}`);
  if (e.saidaContem !== undefined && !saida.includes(limpar(e.saidaContem))) falhas.push(`a saída não contém ${JSON.stringify(e.saidaContem)}`);
  if (e.saidaNaoContem !== undefined && saida.includes(limpar(e.saidaNaoContem))) falhas.push(`a saída contém ${JSON.stringify(e.saidaNaoContem)}, que não deveria aparecer`);

  if (r.truncada && (e.saidaContem !== undefined || e.saidaNaoContem !== undefined)) {
    return { situacao: 'nao-rodou', motivo: 'a saída passou do limite guardado e foi cortada: não dá para afirmar o que ela contém ou não contém' };
  }
  if (falhas.length === 0) return { situacao: 'passou', motivo: 'o código de saída e a saída bateram com o esperado' };

  // Falha por falta de dependência ou de ferramenta não é falha de comportamento: é de ambiente.
  if (r.codigo !== 0) {
    const ausente = ADAPTADORES.map((a) => a.ferramentaAusente?.(r.saida ?? '', criterio.comando) ?? null).find(Boolean);
    if (ausente) return { situacao: 'nao-rodou', motivo: `o ${ausente} não está instalado neste ambiente` };
    const ambiente = trechoDeFalhaDeAmbiente(r.saida ?? '', ADAPTADORES);
    if (ambiente) return { situacao: 'nao-rodou', motivo: `falha de ambiente, não de comportamento (dependência ou módulo ausente): "${ambiente}"` };
  }
  return { situacao: 'falhou', motivo: falhas.join('; ') };
}

/**
 * Executa cada critério, na ordem do arquivo, com o executor que o motor usa para tudo (mesmo ambiente filtrado,
 * mesmo tempo limite e, se pedido, mesmo contêiner). "rodar(comando, critério)" devolve { r, bloqueio, registro }.
 */
export async function executarCriterios(criterios, rodar, progresso) {
  const resultados = [];
  for (const criterio of criterios) {
    progresso?.(`Critério ${criterio.id}: ${criterio.comando}`);
    let execucao;
    try {
      execucao = await rodar(criterio.comando, criterio);
    } catch (e) {
      execucao = { r: null, bloqueio: null, erro: e?.message ?? String(e) };
    }
    const a = execucao.erro ? { situacao: 'nao-rodou', motivo: `erro interno ao executar: ${execucao.erro}` } : avaliarCriterio(criterio, execucao);
    resultados.push({
      id: criterio.id,
      descricao: criterio.descricao,
      comando: criterio.comando,
      esperado: criterio.esperado,
      situacao: a.situacao,
      motivo: a.motivo,
      execucao: execucao.registro?.id ?? null,
      codigoDeSaida: execucao.r?.codigo ?? null,
      trechoDaSaida: execucao.r ? trecho(execucao.r.saida) : '',
    });
  }
  return resultados;
}
