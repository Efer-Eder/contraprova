// Execução separada por unidade de monorepo e por ecossistema. Cada unidade de execução do plano
// (veja unidades.js) roda a suíte dela com o adaptador do ecossistema dela, no diretório dela, e faz a
// prova de eficácia dela. A decisão de cada unidade e a agregada vêm de decidir.js.
import { ErroDeConfiguracao, NOME_DO_ARQUIVO } from './configuracao.js';
import { adaptadorPorId, GENERICO } from './ecossistemas/index.js';
import { caminhoDaUnidade, rotuloDaUnidade } from './unidades.js';
import { resumirMutantes } from './provar.js';

/**
 * Liga cada comando de "unidades" do contraprova.json a uma unidade de execução do plano.
 * Caminho que não existe, ecossistema que não está na unidade ou caminho com mais de um ecossistema sem
 * a chave "ecossistema" são erros: nada do arquivo é ignorado em silêncio.
 * @returns {Map<object, string>} unidade do plano -> comando
 */
export function ligarComandosConfigurados(plano, unidadesDoArquivo) {
  const ligados = new Map();
  for (const [caminho, valor] of Object.entries(unidadesDoArquivo ?? {})) {
    const doCaminho = plano.unidades.filter((u) => u.caminho === caminho);
    const conhecidos = [...new Set(plano.unidades.map((u) => u.caminho))].join(', ') || 'nenhuma';
    if (doCaminho.length === 0) {
      throw new ErroDeConfiguracao(`${NOME_DO_ARQUIVO} inválido: a unidade "${caminho}" de "unidades" não existe (unidades com ecossistema reconhecido: ${conhecidos}).`);
    }
    let alvo;
    if (valor.ecossistema !== undefined) {
      alvo = doCaminho.find((u) => u.ecossistema === valor.ecossistema);
      if (!alvo) {
        throw new ErroDeConfiguracao(`${NOME_DO_ARQUIVO} inválido: a unidade "${caminho}" não tem o ecossistema "${valor.ecossistema}" (tem: ${doCaminho.map((u) => u.ecossistema).join(', ')}).`);
      }
    } else if (doCaminho.length > 1) {
      throw new ErroDeConfiguracao(
        `${NOME_DO_ARQUIVO} inválido: a unidade "${caminho}" tem mais de um ecossistema (${doCaminho.map((u) => u.ecossistema).join(', ')}): diga qual com a chave "ecossistema".`,
      );
    } else {
      [alvo] = doCaminho;
    }
    ligados.set(alvo, valor.comandoDeTeste);
  }
  return ligados;
}

/** Texto da coluna "Execução" da tabela de unidades de monorepo, conforme o que aconteceu. */
export function execucaoDaUnidade(unidade, resultados, modo) {
  if (modo === 'por-unidade') {
    const deles = resultados.filter((r) => r.caminho === unidade.caminho);
    if (deles.length === 0) return 'sem ecossistema reconhecido: não executada';
    return deles
      .map((r) => (r.executar ? `${r.nome}: executada separadamente` : `${r.nome}: ignorada (sem código-fonte próprio)`))
      .join('; ');
  }
  return 'não executada separadamente (comando único na raiz)';
}

/** Prova agregada, só para os campos que o relatório e o resumo leem; o detalhe de cada prova fica em cada unidade. */
function agregarProva(resultados) {
  const comProva = resultados.filter((r) => r.prova);
  if (comProva.length === 0) return undefined;
  const naoExecutada = comProva.find((r) => !r.prova.executada);
  return {
    executada: !naoExecutada,
    desligada: false,
    porUnidade: true,
    motivoInconclusivo: naoExecutada ? `unidade ${rotuloDaUnidade(naoExecutada)}: ${naoExecutada.prova.motivoInconclusivo ?? 'motivo não registrado'}` : null,
    orcamento: { reduzido: comProva.some((r) => r.prova.orcamento?.reduzido), porUnidade: true },
    mutantes: comProva.flatMap((r) => r.prova.mutantes.map((m) => ({ ...m, unidade: r.caminho }))),
    arquivosDeAmbienteOmitidos: comProva.find((r) => r.prova.arquivosDeAmbienteOmitidos)?.prova.arquivosDeAmbienteOmitidos ?? { total: 0, nomes: [] },
  };
}

/**
 * Executa o plano, uma unidade de cada vez (em ordem fixa: a raiz e depois os caminhos em ordem alfabética,
 * e dentro de cada pasta a ordem dos adaptadores). Com "provar" só faz a prova; com "verificar", os testes e
 * a prova. Devolve as unidades com o que foi executado em cada uma e a prova agregada.
 */
export async function executarPorUnidade(ctx, d, o, f) {
  const { comando, dir, configuradas, tempoLimiteMs, limite, provaDesligada, ambiente, progresso, isolamento = null, semFoco = false, reaproveitar = null } = o;
  const resultados = [];
  for (const u of o.plano.unidades) {
    const r = { ...u, comando: null, execucao: null, prova: null };
    resultados.push(r);
    if (!u.executar) continue;
    const rotulo = rotuloDaUnidade(u);
    // Segunda passada (--projeto-inteiro): reaproveita o comando e a execução dos testes da primeira, e só refaz a prova.
    const anterior = reaproveitar?.find((p) => p.caminho === u.caminho && p.ecossistema === u.ecossistema);
    if (reaproveitar && !anterior?.comando) continue;
    const doArquivo = configuradas.get(u);
    const detectado = anterior ? { comando: anterior.comando.comando, origem: anterior.comando.origem } : doArquivo ? { comando: doArquivo, origem: `${NOME_DO_ARQUIVO} (unidades)` } : u.comandoDeTeste;
    if (!detectado) {
      ctx.avisos.push(`Unidade ${rotulo}: sem comando de teste detectado e sem comando em "unidades" do ${NOME_DO_ARQUIVO}.`);
      continue;
    }
    const abs = caminhoDaUnidade(dir, u.caminho);
    const ajuste = anterior ? { comando: detectado.comando, nota: null } : f.ajustarComando(detectado.comando, abs);
    r.comando = { comando: ajuste.comando, origem: ajuste.nota ? `${detectado.origem}; executado com ${ajuste.nota}` : detectado.origem };
    const adaptador = u.semAdaptador ? GENERICO : adaptadorPorId(u.ecossistema);
    const extra = { unidade: u.caminho, ecossistema: u.ecossistema, ...(reaproveitar ? { avaliacao: 'projeto-inteiro' } : {}) };
    const avisar = progresso ? (t) => progresso(`[${rotulo}] ${t}`) : undefined;

    let testesRodaram = comando === 'provar';
    if (anterior) {
      r.execucao = anterior.execucao;
      const e = r.execucao;
      testesRodaram = Boolean(e) && !e.tempoEsgotado && !e.naoExecutavel && !e.erroDeExecucao && e.codigo === 0;
    } else if (comando === 'verificar') {
      avisar?.(`Executando os testes: ${r.comando.comando}`);
      r.execucao = await f.executarTestes(d, ctx, r.comando.comando, tempoLimiteMs, [adaptador], { cwd: abs, extra });
      const e = r.execucao;
      testesRodaram = !e.tempoEsgotado && !e.naoExecutavel && !e.erroDeExecucao && e.codigo === 0;
    }
    if (!testesRodaram || provaDesligada) continue;
    if (!adaptador.capacidades.prova) {
      r.prova = { executada: false, desligada: false, mutantes: [], motivoInconclusivo: f.motivoSemProva([adaptador], r.execucao) };
      continue;
    }
    const iso = isolamento?.ativo ? isolamento.resolver(adaptador, rotulo) : null;
    if (iso && !iso.ok) {
      r.prova = { executada: false, desligada: false, mutantes: [], motivoInconclusivo: `o isolamento pedido não está disponível: ${iso.motivo}` };
      continue;
    }
    r.prova = await d.provar(dir, {
      ...(iso ? { isolamento: { motor: iso.motor, imagemId: iso.imagemId }, aoCopiar: (info) => isolamento.registrarCopia(info) } : {}),
      adaptadores: [adaptador],
      comando: r.comando.comando,
      limite,
      tempoLimiteMs,
      registrar: (tipo, x) => ctx.registrador.registrar(tipo, x, extra),
      progresso: avisar,
      ambiente,
      unidade: { caminho: u.caminho, aninhadas: u.aninhadas },
      ...(comando === 'verificar'
        ? {
            arquivosAlterados: !semFoco && ctx.comparacao?.ok ? ctx.comparacao.arquivosDaAlteracao : null,
            linhasAlteradas: !semFoco && ctx.comparacao?.ok ? ctx.comparacao.linhasAlteradas : null,
            execucaoPrincipalPassou: true,
          }
        : {}),
    });
  }
  return { resultados, prova: agregarProva(resultados) };
}

/** O que o relatório guarda de cada unidade: a unidade do plano, o que foi executado e a decisão dela. */
export function resumirUnidade(r, decisaoDaUnidade) {
  const e = r.execucao;
  return {
    caminho: r.caminho,
    ecossistema: { id: r.ecossistema, nome: r.nome },
    marcadores: r.marcadores,
    executada: r.executar,
    semAdaptador: Boolean(r.semAdaptador),
    motivoSemExecucao: r.motivoSemExecucao,
    arquivosDeCodigo: r.arquivosDeCodigo,
    inventario: r.totais,
    comandoDeTeste: r.comando,
    execucaoDosTestes: e ? { execucao: e.id, codigoDeSaida: e.codigoDeSaida, testesExecutados: e.testesExecutados ?? null } : null,
    prova: r.prova ? { ...r.prova, resumo: resumirMutantes(r.prova.mutantes) } : null,
    decisao: r.executar ? (decisaoDaUnidade?.decisao ?? null) : 'ignorada',
    motivos: decisaoDaUnidade?.motivos ?? [],
    naoVerificado: decisaoDaUnidade?.naoVerificado ?? [],
    escopo: decisaoDaUnidade?.escopo ?? null,
  };
}
