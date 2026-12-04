import fs from 'node:fs';
import path from 'node:path';
import { FRASE_DE_AUTORIDADE, NIVEL_DE_AUTORIDADE, POLITICA_PADRAO } from './decidir.js';
import { resumirMutantes } from './provar.js';
import { TIPOS_DE_SINAL } from './sinais.js';
import { formatarDuracao } from './util.js';
import { createHash } from 'node:crypto';
import { suspeitasContadas } from './comparar.js';
import { montarResumoSimples, resumoEmMarkdown } from './resumo.js';

export const VERSAO_DO_ESQUEMA = 1;

export const AVISO_DE_ISOLAMENTO =
  'O código analisado continua rodando com as permissões do usuário, com acesso à rede, ao disco e a serviços. ' +
  'Filtrar o ambiente e não copiar arquivos .env reduz o risco, não o elimina. Isto não é isolamento (use --isolamento conteiner).';

export const AVISO_DE_ISOLAMENTO_CONTEINER =
  'O código analisado rodou dentro de um contêiner, sobre uma cópia, sem rede e sem o ambiente do usuário. Contêiner não é máquina virtual: o kernel é compartilhado. ' +
  'Isto reduz o risco, não é garantia. A seção "Isolamento" diz o que protege e o que não protege.';

export function montarJson(c) {
  return {
    versaoDoEsquema: VERSAO_DO_ESQUEMA,
    motor: { nome: 'contraprova', versao: c.versaoDoMotor },
    geradoEm: new Date().toISOString(),
    comando: c.comando,
    projeto: { nome: c.nomeDoProjeto },
    ambiente: {
      plataforma: process.platform,
      arquitetura: process.arch,
      node: process.version,
      git: c.investigacao ? c.investigacao.git : { ativo: false, commit: null, arvoreSuja: null },
    },
    nivelDeAutoridade: NIVEL_DE_AUTORIDADE,
    politica: POLITICA_PADRAO,
    opcoes: c.opcoes,
    configuracao: c.configuracao ?? null,
    investigacao: c.investigacao,
    ecossistemas: c.ecossistemas ?? null,
    comandoDeTeste: c.comandoUsado ? { comando: c.comandoUsado, origem: c.origemDoComando } : null,
    execucoes: c.registros,
    modoDeExecucao: c.modoDeExecucao ?? null,
    unidades: c.unidades ?? null,
    execucaoDosTestes: c.execucao
      ? {
          execucao: c.execucao.id,
          codigoDeSaida: c.execucao.codigoDeSaida,
          testesExecutados: c.execucao.testesExecutados ?? null,
        }
      : null,
    prova: c.prova
      ? { ...c.prova, resumo: resumirMutantes(c.prova.mutantes) }
      : { executada: false, desligada: Boolean(c.provaDesligada) },
    esteira: c.esteira ?? null,
    comparacao: c.comparacao ?? null,
    historico: c.historico ?? null,
    linhaDeBase: c.linhaDeBase ?? null,
    baseEscolhida: c.baseEscolhida ?? null,
    independentes: c.independentes ?? null,
    projetoInteiro: c.projetoInteiro ?? null,
    escopo: c.escopo ?? null,
    isolamento: c.isolamentoRelatorio ?? null,
    seguranca: c.ambienteDoFilho
      ? {
          isolamento: c.isolamentoRelatorio?.isolamento === true,
          aviso: c.isolamentoRelatorio?.isolamento === true ? AVISO_DE_ISOLAMENTO_CONTEINER : AVISO_DE_ISOLAMENTO,
          ambiente: c.ambienteDoFilho,
          arquivosDeAmbienteOmitidos: c.prova?.arquivosDeAmbienteOmitidos ?? { total: 0, nomes: [] },
        }
      : null,
    decisao: c.decisao ?? null,
    motivos: c.motivos ?? [],
    naoVerificado: c.naoVerificado ?? [],
    avisos: c.avisos ?? [],
    observacaoSobreSaidas:
      'A saída completa dos testes foi gravada localmente em execucoes/. Ela contém o que o próprio teste imprimiu, inclusive segredos, se algum teste os imprimir.',
  };
}

const ROTULO_DECISAO = {
  aprovado: 'APROVADO',
  bloqueado: 'BLOQUEADO',
  inconclusivo: 'INCONCLUSIVO',
};

const EXPLICACAO_DECISAO = {
  aprovado:
    'Os testes passaram e todos os defeitos válidos introduzidos foram detectados. Isso vale só para o que foi executado, descrito abaixo.',
  bloqueado: 'Os testes do projeto rodaram e falharam. Enquanto isso não for corrigido, não há como dizer que o projeto funciona.',
  inconclusivo:
    'O motor não tem evidência suficiente para dizer que o projeto funciona. Inconclusivo não é aprovação: é falta de prova.',
};

function lista(itens) {
  return itens.length === 0 ? ['Nenhum.', ''] : [...itens.map((i) => `- ${i}`), ''];
}

const ROTULO_DA_CAPACIDADE = {
  inventario: 'inventário',
  execucao: 'execução',
  prova: 'prova',
  validacaoDeSintaxe: 'sintaxe',
  sinais: 'sinais',
  comparacao: 'comparação',
};

function secaoDeIsolamento(i) {
  const L = ['## Isolamento', ''];
  L.push(`Modo: **${i.modo}** (${i.origemDoModo}).`, '');
  if (i.modo === 'nenhum') {
    L.push(`**${i.aviso}** Isto não é isolamento.`, '', i.como, '');
  } else if (!i.isolamento) {
    L.push(`**O isolamento pedido não estava disponível, e por isso nada foi executado.** ${i.indisponivel}`, '');
    L.push('O motor nunca cai para "sem isolamento": o resultado é inconclusivo.', '');
  } else {
    L.push(`- Motor de contêiner: ${i.motor.nome}, \`${i.motor.versao}\`.`);
    if (i.imagens.length === 0) L.push('- Imagens: nenhuma foi usada (nenhuma execução chegou a rodar).');
    for (const img of i.imagens) {
      if (img.indisponivel) {
        L.push(`- Imagem \`${img.referencia}\` (${img.usadaPor.join(', ') || 'projeto'}): indisponível. ${img.indisponivel}`);
        continue;
      }
      L.push(`- Imagem \`${img.referencia}\` (${img.usadaPor.join(', ') || 'projeto'}): id \`${img.id}\`${img.repoDigests.length > 0 ? `, digest ${img.repoDigests.map((x) => `\`${x}\``).join(', ')}` : ', sem digest de registro (imagem local)'}, ${img.sistema ?? '?'}/${img.arquitetura ?? '?'}.${img.fixadaPorDigest ? '' : ' A referência não é fixada por digest: a tag pode apontar para outra imagem depois; o id acima é o que foi usado de fato.'}`);
    }
    L.push(`- Usuário dentro do contêiner: \`${i.usuario}\`.`, `- Ambiente: ${i.ambiente}`);
    L.push(`- Limites por execução: ${i.limites.memoria} de memória (sem swap), ${i.limites.cpus} CPUs, ${i.limites.processos} processos, /tmp de ${i.limites.tmp} em memória.`);
    L.push(`- Cópia: ${i.copia.descricao}`);
    L.push(`  - Cópias feitas: ${i.copia.copias}; pastas de dependências copiadas: ${i.copia.dependenciasCopiadas.length > 0 ? i.copia.dependenciasCopiadas.map((n) => `\`${n}\``).join(', ') : 'nenhuma'}; links simbólicos preservados em node_modules: ${i.copia.linksSimbolicosPreservados}; omitidos: ${i.copia.linksSimbolicosOmitidos}.`);
    if (i.copia.arquivosDeAmbienteOmitidos.length > 0) L.push(`  - Arquivos de ambiente não copiados: ${i.copia.arquivosDeAmbienteOmitidos.map((n) => `\`${n}\``).join(', ')}.`);
    L.push('', 'Argumentos fixos do contêiner:', '', '```text', ...i.argumentos, '```', '');
    for (const l of i.limitesDaProtecao) L.push(`- Limite: ${l}`);
    L.push('');
  }
  L.push('### O que o modo protege e o que não protege', '', '| Item | Protegido? | Como | Medição |', '|---|---|---|---|');
  for (const t of i.tabela) L.push(`| ${t.item} | ${t.protegido} | ${t.como} | ${t.medicao} |`);
  L.push('', 'A coluna "Medição" diz o que foi medido por teste do motor (a sonda em `motor/exemplos/isolamento-sonda`, rodada por `motor/testes/isolamento.test.js`) e o que vale só pelo desenho do modo. Medido num ambiente de teste não é medido neste computador.', '');
  return L;
}

/** Seção "Ciclo automatizado": cada verificação, cada chamada do agente e por que o ciclo parou. */
function secaoDoCiclo(c) {
  const L = ['## Ciclo automatizado', '', `**${c.aviso}**`, ''];
  L.push(`- Comando do agente: \`${String(c.agente).replace(/`/g, "'")}\`.`);
  L.push(`- Máximo de chamadas do agente: ${c.maximoDeCiclos}; tempo limite de cada chamada: ${c.tempoLimiteDoAgenteSegundos} s.`);
  L.push(`- Base das rodadas depois do agente: ${c.base.origem}${c.base.ref ? ` (\`${String(c.base.ref).slice(0, 12)}\`)` : ''}.`);
  L.push(`- Instrução que o agente recebe junto com o relatório: ${c.instrucaoParaOAgente}`, '');
  L.push('| Passo | O que rodou | Resultado | Detalhe |', '|---|---|---|---|');
  for (const x of c.verificacoes) {
    L.push(`| verificação ${x.numero} | ${x.numero === 0 ? 'verificação inicial' : `depois da chamada ${x.numero} do agente`} | ${x.decisao.toUpperCase()} (saída ${x.codigoDeSaida}) | ${x.novosEnfraquecimentos.length > 0 ? `${x.novosEnfraquecimentos.length} enfraquecimento(s) novo(s)` : `${x.motivos.length} motivo(s)`} |`);
    const a = c.agentes[x.numero];
    if (a) {
      const como = a.tempoEsgotado ? 'passou do tempo limite' : a.naoExecutavel ? 'comando não existe' : a.erroDeExecucao ? `erro: ${String(a.erroDeExecucao).replace(/\|/g, '/')}` : `código de saída ${a.codigoDeSaida}`;
      L.push(`| agente ${a.ciclo} | chamada do agente | ${como} | ${formatarDuracao(a.duracaoMs)}; ${a.arvoreMudou === false ? 'não alterou nenhum arquivo' : a.arvoreMudou === true ? 'alterou arquivos' : 'não foi possível saber se alterou arquivos'}; saída em \`${a.arquivoDeSaida}\` (sha256 \`${a.sha256DaSaida.slice(0, 16)}...\`) |`);
    }
  }
  L.push('');
  const novos = c.verificacoes.flatMap((x) => x.novosEnfraquecimentos.map((n) => ({ ...n, numero: x.numero })));
  for (const n of novos) L.push(`- Enfraquecimento novo na verificação ${n.numero} (${n.fonte}): ${n.arquivo ? `\`${n.arquivo}\`: ` : ''}${n.descricao}`);
  if (novos.length > 0) L.push('');
  L.push(c.parada ? `Parou: **${c.parada.motivo}**. ${c.parada.descricao}.` : 'O ciclo continuava neste ponto.', '', 'A saída de cada chamada do agente está gravada localmente e pode conter segredos que o agente imprimiu. O histórico (`historico.jsonl`) guarda uma linha por verificação, com o número do ciclo.', '');
  return L;
}

const ROTULO_DO_NIVEL ={ suspeita: 'suspeita', observacao: 'observação' };

/** Seção "Verificações independentes": achados, critérios executáveis e testes gerados (hipótese), cada um com a evidência. */
function secaoDeIndependentes(ind) {
  const L = ['## Verificações independentes', '', `Natureza: ${ind.natureza}`, ''];
  if (ind.foco) L.push(`Foco: ${ind.foco.motivo} (${ind.foco.arquivos.length} arquivo(s)).`, '');
  L.push(`Achados: ${ind.suspeitas} suspeita(s) e ${ind.observacoes} observação(ões). Suspeita deixa a decisão inconclusiva; observação não muda a decisão.`, '');
  if (ind.achados.length === 0) L.push('Nenhum achado pelas regras desta versão. Isso não prova que as dependências, a documentação e o código estejam certos.', '');
  for (const a of ind.achados) {
    L.push(`- **${ROTULO_DO_NIVEL[a.nivel]}, ${a.tipo}** em \`${a.arquivo}${a.linha ? `:${a.linha}` : ''}\`: ${a.descricao}`);
    for (const e of a.evidencia ?? []) L.push(`  - \`${String(e).replace(/`/g, "'")}\``);
  }
  if (ind.achados.length > 0) L.push('');
  if (ind.mocks) {
    const classes = Object.entries(ind.mocks.porClasse).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}: ${v}`).join(', ');
    L.push('### Mocks nos testes', '', `Natureza: ${ind.mocks.natureza}`, '', `Substituições achadas: ${ind.mocks.mocks} em ${ind.mocks.arquivosComMock} de ${ind.mocks.arquivosDeTeste} arquivo(s) de teste${classes ? ` (por classe: ${classes})` : ''}. Mock é prática legítima: só a combinação descrita nos limites vira suspeita.`, '');
  }
  const nm = ind.dependencias.nomesImportados;
  if (nm?.node || nm?.python) {
    L.push('### Nomes importados contra o pacote instalado', '');
    if (nm.node) L.push(`Node.js: ${nm.node.importacoesLidas} importação(ões) com nomes lidas, ${nm.node.nomesConferidos} nome(s) conferido(s) (${nm.node.nomesExistentes} existe(m), ${nm.node.nomesInexistentes} inexistente(s), ${nm.node.nomesIndecididos} sem como decidir lendo o disco).`);
    if (nm.carregarDependencias) {
      L.push(`Carregamento (--carregar-dependencias, executa código das dependências): Node.js ${nm.node?.carregados ?? 0} carregado(s) e ${nm.node?.naoCarregados ?? 0} sem sucesso${nm.python ? `; Python ${nm.python.carregados} importado(s) e ${nm.python.naoCarregados} sem sucesso` : ''}.`);
    } else {
      L.push('Sem --carregar-dependencias o motor só lê arquivos do pacote (tipos e JavaScript) e não executa nada; nomes que não dá para decidir assim ficam como observação, e em Python não há conferência de nomes.');
    }
    L.push('');
  }
  const alg = ind.alegacoes;
  if (alg) {
    L.push('### Alegações do agente conferidas', '', `**${alg.aviso}**`, '');
    L.push(`Origem: ${alg.origem}${alg.arquivo ? ` (\`${alg.arquivo}\`)` : ''}. ${alg.total} alegação(ões): ${alg.confirmadas} confirmada(s), ${alg.contrariadas} contrariada(s), ${alg.naoVerificaveis} não verificável(is).`, '');
    if (alg.erro) L.push(`**Erro:** ${alg.erro}.`, '');
    for (const i of alg.ignoradas ?? []) L.push(`- Ignorada: ${i}.`);
    if (alg.resultados.length > 0) {
      L.push('| # | Alegação | Resultado | Evidência |', '|---|---|---|---|');
      const rot = { confirmada: 'confirmada', contrariada: 'CONTRARIADA', 'nao-verificavel': 'não verificável' };
      for (const r of alg.resultados) {
        const eco = Object.entries(r.alegacao).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(', ').replace(/\|/g, '/').replace(/`/g, "'");
        L.push(`| ${r.indice} | \`${eco}\` | ${rot[r.situacao]}${r.bloqueia ? ' (bloqueia)' : ''} | ${r.evidencia.map((e) => String(e).replace(/\s+/g, ' ').replace(/[|`]/g, "'")).join('; ').slice(0, 400)}${r.execucao ? ` (execução ${r.execucao})` : ''} |`);
      }
    }
    L.push('');
  }
  if (ind.dependencias.go.length > 0) {
    L.push('### Go', '', '| Módulo | Ferramenta | Código de saída | Resultado |', '|---|---|---|---|');
    for (const g of ind.dependencias.go) L.push(`| \`${g.modulo}\` | \`${g.comando}\` | ${g.codigoDeSaida ?? '-'} | ${g.situacao} |`);
    L.push('');
  }
  if (ind.dependencias.registro) {
    const reg = ind.dependencias.registro;
    L.push('### Registro do npm (--consultar-registro)', '');
    if (reg.respostas.length === 0) L.push(reg.observacao ?? 'Nenhuma consulta feita.', '');
    else {
      L.push('| Pacote | Existe | Código | Resposta |', '|---|---|---|---|');
      for (const r of reg.respostas) L.push(`| \`${r.pacote}\` | ${r.existe === true ? 'sim' : r.existe === false ? 'não (404)' : 'sem resposta conclusiva'} | ${r.codigoDeSaida ?? '-'} | \`${r.resposta.replace(/\s+/g, ' ').replace(/[`|]/g, "'").slice(0, 120)}\` |`);
      L.push('');
    }
  }
  const c = ind.criterios;
  if (c.total > 0) {
    L.push('### Critérios de aceitação executáveis', '', `**${c.aviso}**`, '');
    L.push('| Critério | Comando | Esperado | Resultado | Execução |', '|---|---|---|---|---|');
    const rotulo = { passou: 'passou', falhou: 'FALHOU', 'nao-rodou': 'não rodou' };
    for (const r of c.resultados) {
      const e = Object.entries(r.esperado).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(', ');
      L.push(`| \`${r.id}\`: ${r.descricao.replace(/\|/g, '/')} | \`${r.comando.replace(/\|/g, '/')}\` | ${e.replace(/\|/g, '/')} | ${rotulo[r.situacao]}: ${r.motivo.replace(/\|/g, '/')} | ${r.execucao ?? '-'} |`);
    }
    L.push('');
  }
  const g = ind.gerador;
  if (g) {
    L.push('### Testes gerados por IA (hipótese, não evidência)', '', `**${g.aviso}**`, '');
    L.push(`- Comando do gerador: \`${g.comando}\`.`, `- Resultado: ${g.situacao}. ${g.motivo}.`);
    if (g.entrada) L.push(`- Entrada enviada por stdin (${g.entrada.bytes} bytes): ${g.entrada.criterios} critério(s), ${g.entrada.documentos.length} documento(s) (${g.entrada.documentos.join(', ') || 'nenhum'}), assinaturas públicas de ${g.entrada.arquivosComAssinaturas} arquivo(s) e ${g.entrada.contratos ?? 0} contrato(s) declarado(s) (tipos, JSDoc, type hints, docstrings) de ${g.entrada.arquivosComContratos ?? 0} arquivo(s). O corpo das funções não é enviado.`);
    if (g.arquivos.length > 0) L.push(`- Arquivos recebidos: ${g.arquivos.map((a) => `\`${a}\``).join(', ')}.`);
    if (g.rejeitados.length > 0) L.push(`- Rejeitados: ${g.rejeitados.join('; ')}.`);
    if (g.comandoDosTestes) L.push(`- Comando que rodou os testes gerados, numa cópia do projeto: \`${g.comandoDosTestes}\`.`);
    L.push('');
  }
  L.push(...ind.limites.map((l) => `- Limite: ${l}`), '');
  return L;
}

function secaoDeEcossistemas(e) {
  const L = ['## Ecossistemas', ''];
  if (e.modo === 'por-unidade') {
    L.push('A execução foi separada por unidade e por ecossistema: cada unidade com código rodou a própria suíte, com o adaptador do ecossistema dela, e teve a própria prova. Veja a seção "Unidades de execução".', '');
  } else if (e.reconhecidos.length === 0 && e.reconhecidosPeloNome.length === 0) {
    L.push(
      e.genericoUsado
        ? 'Nenhum ecossistema com adaptador especializado foi reconhecido. O comando de teste foi executado pelo adaptador genérico: só o código de saída foi usado, sem inventário de testes e sem prova de eficácia.'
        : 'Nenhum ecossistema reconhecido.',
      '',
    );
  } else if (e.reconhecidos.length > 0) {
    L.push('| Ecossistema | Marcadores | Comando de teste detectado | Testes executados | Sabe fazer |', '|---|---|---|---|---|');
    for (const x of e.reconhecidos) {
      const faz = Object.entries(x.capacidades).filter(([, ok]) => ok).map(([c]) => ROTULO_DA_CAPACIDADE[c] ?? c).join(', ') || 'nada';
      L.push(
        `| ${x.nome} | ${x.marcadores.map((m) => `\`${m}\``).join(', ') || 'arquivos de teste'} | ${x.comandoDeTeste ? `\`${x.comandoDeTeste.comando}\`` : 'nenhum'} | ${x.testesExecutados ? 'sim' : 'não'} | ${faz} |`,
      );
    }
    L.push('');
    const nao = e.reconhecidos.filter((x) => !x.testesExecutados);
    if (nao.length > 0) {
      L.push(
        `Os testes de ${nao.map((x) => x.nome).join(', ')} NÃO foram executados: foi executado um único comando de teste (${e.motivoDoComandoUnico ?? 'na raiz'}). Isso impede afirmar algo sobre o código desse(s) ecossistema(s), e a prova de eficácia não introduziu defeitos nele(s).`,
        '',
      );
    }
  }
  for (const r of e.reconhecidosPeloNome) {
    L.push(`- ${r.nome}, pelo arquivo \`${r.marcador}\`: reconhecido pelo nome, sem adaptador especializado: só execução genérica (código de saída).`);
  }
  if (e.reconhecidosPeloNome.length > 0) L.push('');
  if (e.genericoUsado && e.reconhecidosPeloNome.length > 0) {
    L.push('O comando de teste foi executado pelo adaptador genérico: só o código de saída foi usado, sem inventário de testes e sem prova de eficácia.', '');
  }
  const m = e.monorepo;
  if (m.marcadoresNaRaiz.length > 0 || m.unidades.length > 0) {
    L.push('### Unidades de monorepo', '');
    if (m.marcadoresNaRaiz.length > 0) L.push(`Marcadores na raiz: ${m.marcadoresNaRaiz.map((x) => `\`${x}\``).join(', ')}.`, '');
    if (m.unidades.length > 0) {
      L.push('| Unidade | Ecossistema | Comando de teste detectado | Execução |', '|---|---|---|---|');
      for (const u of m.unidades) {
        const eco = u.ecossistemas.map((x) => x.nome).join(', ') || 'não reconhecido';
        const cmd = u.ecossistemas.map((x) => (x.comandoDeTeste ? `\`${x.comandoDeTeste.comando}\`` : 'nenhum')).join(', ') || 'nenhum';
        L.push(`| \`${u.caminho}\` | ${eco} | ${cmd} | ${u.execucao} |`);
      }
      L.push('');
    }
  }
  return L;
}

const ROTULO_DA_DECISAO_DA_UNIDADE = { aprovado: 'APROVADA', bloqueado: 'BLOQUEADA', inconclusivo: 'INCONCLUSIVA', ignorada: 'IGNORADA' };

/** Uma seção por unidade de execução: caminho, ecossistema, comando, testes, prova e decisão dela. */
function secaoDeUnidades(r) {
  const L = ['## Unidades de execução', ''];
  L.push(
    `${r.modoDeExecucao?.motivo ? `Modo: por unidade (${r.modoDeExecucao.motivo}). ` : ''}` +
      'Cada unidade com código roda a própria suíte e tem a própria prova de eficácia, com o orçamento de defeitos valendo por unidade (então o total de defeitos pode passar do padrão). ' +
      'Qualquer unidade bloqueada bloqueia o projeto; qualquer unidade inconclusiva deixa o projeto inconclusivo; aprovado só se todas as unidades com código forem aprovadas.',
    '',
  );
  L.push('| Unidade | Ecossistema | Código-fonte | Comando | Testes | Prova | Decisão |', '|---|---|---|---|---|---|---|');
  for (const u of r.unidades) {
    const caminho = u.caminho === '.' ? 'raiz' : `\`${u.caminho}\``;
    const testes = u.execucaoDosTestes ? (u.execucaoDosTestes.codigoDeSaida === 0 ? 'passaram' : `código ${u.execucaoDosTestes.codigoDeSaida}`) : 'não rodaram';
    const s = u.prova?.executada ? `${u.prova.resumo.detectados} de ${u.prova.resumo.validos} válidos detectados` : u.prova ? 'não rodou' : 'não feita';
    L.push(
      `| ${caminho} | ${u.ecossistema.nome} | ${u.arquivosDeCodigo} arquivo(s) | ${u.comandoDeTeste ? `\`${u.comandoDeTeste.comando}\`` : 'nenhum'} | ${u.executada ? testes : '-'} | ${u.executada ? s : '-'} | ${ROTULO_DA_DECISAO_DA_UNIDADE[u.decisao] ?? 'sem decisão (só prova)'} |`,
    );
  }
  L.push('');
  for (const u of r.unidades) {
    L.push(`### ${u.caminho === '.' ? 'Raiz' : `\`${u.caminho}\``} (${u.ecossistema.nome})`, '');
    if (!u.executada) {
      L.push(`Ignorada: ${u.motivoSemExecucao}. Nada é afirmado sobre ela.`, '');
      continue;
    }
    L.push(
      `- Comando de teste: ${u.comandoDeTeste ? `\`${u.comandoDeTeste.comando}\` (${u.comandoDeTeste.origem})` : 'nenhum detectado e nenhum informado em "unidades"'}.`,
      `- Testes: ${u.execucaoDosTestes ? `código de saída ${u.execucaoDosTestes.codigoDeSaida}${u.execucaoDosTestes.testesExecutados !== null ? `, ${u.execucaoDosTestes.testesExecutados} teste(s) executado(s)` : ''}` : 'não executados'}.`,
      `- Inventário: ${u.inventario.arquivosDeTeste} arquivo(s) de teste, cerca de ${u.inventario.testesEstimados} teste(s), ${u.inventario.testesIgnorados} ignorado(s).`,
      `- Decisão da unidade: ${ROTULO_DA_DECISAO_DA_UNIDADE[u.decisao] ?? 'sem decisão (só prova)'}.`,
      '',
    );
    if (u.motivos.length > 0) L.push(...lista(u.motivos));
    if (u.prova) L.push(...linhasDaProva(u.prova, '####'));
  }
  return L;
}

/** Linhas do Markdown da prova de eficácia de um projeto ou de uma unidade. "h" é o prefixo do título (## ou ####). */
function linhasDaProva(prova, h) {
  const L = [];
  L.push(`${h} Prova de eficácia dos testes`, '');
  if (!prova.executada) {
    L.push(`Não rodou: ${prova.motivoInconclusivo ?? 'motivo não registrado'}`, '');
  } else {
    L.push(
      'Defeitos simples foram introduzidos, um de cada vez, numa cópia temporária do projeto (apagada ao final). O projeto original não foi alterado. A seleção é por regra fixa e é só uma amostra.',
      '',
    );
    const e = prova.escopo;
    if (e) {
      const cod = (ps) => ps.map((p) => `\`${p}\``).join(', ');
      L.push(`Regra de escopo: \`${e.regra}\`. ${e.descricao}`, '', `- Pastas com pontos de mutação: ${cod(e.pastas) || 'nenhuma'}.`);
      if (e.despriorizadas?.length) L.push(`- Despriorizadas: ${cod(e.despriorizadas)}.`);
      if (e.ignoradas?.length) L.push(`- Fora do escopo: ${cod(e.ignoradas)}.`);
      L.push('');
    }
    L.push('| # | Arquivo e linha | Troca | Resultado |', '|---|---|---|---|');
    for (const m of prova.mutantes) L.push(`| ${m.id} | \`${m.arquivo}:${m.linha}\` | \`${m.troca.replace(/\|/g, '\\|')}\` | ${m.resultado} |`);
    L.push('');
    const o = prova.orcamento;
    if (o) {
      L.push(
        `Defeitos usados: ${o.utilizados} de ${o.candidatos} pontos possíveis (pedido: ${o.solicitado}; padrão: ${o.padrao}).${o.reduzido ? ' **Critério reduzido: a decisão nunca é aprovada.**' : ''}`,
        '',
      );
    }
    if (prova.sentinela) {
      L.push(
        `Sentinela (a cópia regravada sem nenhuma mudança): ${prova.sentinela.passou ? 'passou' : 'NÃO passou'}. ` +
          `Execução base de novo no fim: ${prova.baseFinal ? (prova.baseFinal.passou ? 'passou' : 'NÃO passou') : 'não rodou'}.`,
        '',
      );
    }
    if (prova.invalidaPor) L.push(`**Prova invalidada:** ${prova.invalidaPor}`, '');
    const lacunas = prova.mutantes.filter((m) => m.resultado === 'não detectado');
    const esgotados = prova.mutantes.filter((m) => m.resultado === 'tempo esgotado');
    const invalidos = prova.mutantes.filter((m) => m.resultado === 'inválido');
    L.push(`${h}# Lacunas (defeitos que os testes não detectaram)`, '');
    L.push(
      ...lista(
        lacunas.map(
          (m) => `\`${m.arquivo}:${m.linha}\`: \`${m.linhaOriginal}\` virou \`${m.linhaMutada}\` e os testes continuaram passando.`,
        ),
      ),
    );
    if (esgotados.length > 0) {
      L.push(`${h}# Tempo esgotado (possível defeito detectado por travamento, não comprovado)`, '');
      L.push(
        ...lista(
          esgotados.map(
            (m) => `\`${m.arquivo}:${m.linha}\`: \`${m.linhaOriginal}\` virou \`${m.linhaMutada}\` e a execução não terminou. Pode ser um laço infinito real, mas isso não conta como detectado.`,
          ),
        ),
      );
    }
    if (invalidos.length > 0) {
      L.push(`${h}# Inválidos (o código alterado nem carregou)`, '');
      L.push(
        ...lista(
          invalidos.map(
            (m) => `\`${m.arquivo}:${m.linha}\`: \`${m.troca}\`. Sinal na saída: \`${(m.motivoInvalido ?? '').replace(/\`/g, "'")}\`. Não conta a favor nem contra os testes.`,
          ),
        ),
      );
    }
  }
  return L;
}

const ORDEM_DAS_CLASSES = ['comprovado', 'suspeito', 'inconclusivo', 'informativo', 'legitimo'];

function secaoDaEsteira(e) {
  const L = ['## Esteira de publicação', '', `Método: ${e.metodo}.`, ''];
  const c = e.classes ?? {};
  L.push(`Achados: ${e.achados.length}. Por classe: ${ORDEM_DAS_CLASSES.map((k) => `${k} ${c[k] ?? 0}`).join(', ')}.`, '');
  if (e.base) L.push(e.base.lida ? `Comparada com a base "${e.base.ref}": cada achado diz se foi introduzido pela alteração ou se já existia.` : `Base: ${e.base.motivo}.`, '');
  L.push('Como cada classe pesa na decisão:', '', ...ORDEM_DAS_CLASSES.map((k) => `- **${k}**: ${e.criterios?.classes?.[k] ?? ''}`), '');
  if (e.achados.length === 0) L.push('Nenhum achado.', '');
  const ordenados = [...e.achados].sort((a, b) => ORDEM_DAS_CLASSES.indexOf(a.classe) - ORDEM_DAS_CLASSES.indexOf(b.classe));
  for (const a of ordenados) {
    const origem = a.introduzido === true ? ', introduzido pela alteração' : a.introduzido === false ? ', já existia na base' : '';
    L.push(`- **${a.classe}${origem}**, ${a.arquivo ? `\`${a.arquivo}${a.linha ? `:${a.linha}` : ''}\`: ` : ''}${a.mensagem}${a.motivoDaClasse ? ` Critério: ${a.motivoDaClasse}.` : ''}`);
    if (a.evidencia) L.push(`  - \`${String(a.evidencia).replace(/`/g, "'")}\``);
  }
  L.push('');
  if (e.criterios?.legitimidade) L.push('Critérios usados para reconhecer o que é legítimo ou só informativo:', '', ...e.criterios.legitimidade.map((x) => `- ${x}`), '');
  L.push(e.autoridade, '');
  return L;
}

function secaoDoHistorico(h) {
  const L = ['## Histórico entre execuções', ''];
  if (!h.ativo) return [...L, `Desligado: ${h.motivo}.`, ''];
  L.push(`**${h.aviso}**`, '');
  if (h.cadeiaQuebrada) L.push('Atenção: a cadeia de sha256 do histórico está quebrada, ou seja, alguma linha foi editada, removida ou reordenada depois de gravada.', '');
  if (h.linhasInvalidas > 0) L.push(`${h.linhasInvalidas} linha(s) do histórico não puderam ser lidas e foram ignoradas.`, '');
  if (h.primeiraExecucao) {
    L.push(`Primeira execução deste projeto registrada em \`${h.arquivo}\`: não há com o que comparar.`, '');
    return L;
  }
  const a = h.anterior;
  L.push(`Comparação com a execução anterior (${a.geradoEm}, commit ${a.commit ? a.commit.slice(0, 12) : 'desconhecido'}), entre ${h.linhasAnteriores} registrada(s):`, '');
  L.push(`- Decisão: ${h.decisaoMudou ? `mudou de ${a.decisao} para a atual` : `a mesma (${a.decisao})`}.`);
  if (h.politicaMudou) L.push('- A versão da política de decisão mudou entre as duas execuções: a comparação entre decisões não é direta.');
  if (h.lacunasComparaveis) {
    L.push(`- Lacunas novas: ${h.lacunasNovas.length === 0 ? 'nenhuma' : h.lacunasNovas.map((x) => `\`${x}\``).join(', ')}.`);
    L.push(`- Lacunas resolvidas: ${h.lacunasResolvidas.length === 0 ? 'nenhuma' : h.lacunasResolvidas.map((x) => `\`${x}\``).join(', ')}.`);
  } else {
    L.push(`- Lacunas: não comparáveis, porque ${h.motivoSemLacunas}.`);
  }
  const mudou = Object.entries(h.contagensQueMudaram);
  if (mudou.length === 0) L.push('- Contagens: sem mudança.');
  for (const [k, v] of mudou) L.push(`- ${k}: ${JSON.stringify(v.antes)} para ${JSON.stringify(v.depois)}.`);
  L.push('');
  return L;
}

export function montarMarkdown(r) {
  const L = [];
  L.push('# Relatório do Contraprova', '');
  L.push(...resumoEmMarkdown(montarResumoSimples(r)));
  if (r.decisao) {
    L.push(`## Decisão: ${ROTULO_DECISAO[r.decisao]}`, '', EXPLICACAO_DECISAO[r.decisao], '');
    if (r.escopo) L.push(`Escopo da decisão: ${r.escopo.descricao}.`, '');
  } else {
    L.push(`Comando executado: \`${r.comando}\`. Este comando não emite decisão.`, '');
  }
  L.push(`**${FRASE_DE_AUTORIDADE}**`, '');
  L.push(
    'Este relatório é uma ferramenta experimental (protótipo). Ele não é uma garantia de que o software está livre de defeitos.',
    '',
  );

  if (r.decisao) {
    L.push('## Por que esta decisão', '', ...lista(r.motivos));
  }

  if (r.projetoInteiro) {
    const pi = r.projetoInteiro;
    L.push('## Avaliação do projeto inteiro (por amostra)', '', `**${pi.rotulo}**`, '', `Decisão desta avaliação: **${ROTULO_DECISAO[pi.decisao]}**. Escopo: ${pi.escopo.descricao}.`, '', ...lista(pi.motivos));
    if (pi.prova?.resumo) {
      const x = pi.prova.resumo;
      L.push(`Defeitos válidos: ${x.validos}; detectados: ${x.detectados}; não detectados: ${x.naoDetectados}; tempo esgotado: ${x.tempoEsgotado}; inválidos: ${x.invalidos}.`, '');
      for (const m of pi.prova.mutantes.filter((y) => y.resultado === 'não detectado')) L.push(`- Lacuna: \`${m.arquivo}:${m.linha}\` (\`${m.troca.replace(/\|/g, '\\|')}\`)`);
      L.push('');
    }
  }

  L.push('## O que foi verificado', '');
  const verificado = [];
  const inv = r.investigacao;
  if (inv) {
    verificado.push(
      `Leitura estática do projeto (nada foi executado nesta etapa): ${inv.totais.arquivosDeTeste} arquivo(s) de teste, cerca de ${inv.totais.testesEstimados} teste(s), ${inv.totais.testesIgnorados} ignorado(s).`,
    );
  }
  for (const e of r.execucoes.filter((x) => x.tipo === 'testes')) {
    const tempo = e.tempoEsgotado ? 'tempo esgotado' : `código de saída ${e.codigoDeSaida}`;
    const onde = e.unidade ? ` na unidade ${e.unidade === '.' ? 'raiz' : e.unidade} (${e.ecossistema})` : '';
    verificado.push(`Execução real do comando \`${e.comando}\`${onde}: ${tempo}, em ${formatarDuracao(e.duracaoMs)}.`);
  }
  if (r.prova?.executada) {
    const s = r.prova.resumo;
    verificado.push(
      `Prova de eficácia: ${s.total} defeito(s) simples introduzido(s) numa cópia do projeto, um por vez${r.prova.porUnidade ? ' (somando as unidades, cada uma com a própria prova)' : ''}. Válidos: ${s.validos}; detectados: ${s.detectados}; não detectados: ${s.naoDetectados}; tempo esgotado (não conta como detectado): ${s.tempoEsgotado}; inválidos (o código alterado nem carregou): ${s.invalidos}; erros: ${s.erros}.`,
    );
  }
  if (r.esteira) verificado.push(`Leitura dos workflows de publicação (heurística de texto): ${r.esteira.workflows.length} arquivo(s).`);
  if (r.comparacao?.ok) {
    verificado.push(`Comparação com a base "${r.comparacao.base}": ${r.comparacao.arquivosAlterados} arquivo(s) alterado(s).`);
  }
  L.push(...lista(verificado));

  L.push('## O que NÃO foi verificado', '', ...lista(r.naoVerificado));

  L.push('## O que fazer agora', '');
  const fazer = [];
  if (r.decisao === 'bloqueado') {
    fazer.push('Leia a saída dos testes (arquivo indicado na seção de execuções) e corrija o código. Não altere os testes só para fazê-los passar.');
  }
  if (r.decisao === 'inconclusivo') {
    fazer.push('Resolva cada motivo listado acima e rode de novo. Não trate este resultado como aprovação.');
  }
  if (r.decisao === 'inconclusivo' && r.prova?.desligada) {
    fazer.push('Rode sem --sem-prova: com a prova desligada a decisão nunca é aprovada.');
  }
  if (r.prova?.orcamento?.reduzido) {
    fazer.push('Volte ao número padrão de defeitos (--mutantes 10 ou mais): com o critério reduzido a decisão nunca é aprovada.');
  }
  if (r.prova?.mutantes?.some((m) => m.resultado === 'tempo esgotado')) {
    fazer.push('Para cada defeito que terminou por tempo esgotado, veja se é um laço infinito real que os testes deveriam pegar (por exemplo com um limite de tempo por teste).');
  }
  if (r.prova?.mutantes?.some((m) => m.resultado === 'não detectado')) {
    fazer.push('Para cada lacuna da prova de eficácia, decida se falta um teste ou se a alteração não muda o comportamento (equivalente).');
  }
  if (r.comparacao?.ok && suspeitasContadas(r.comparacao).length > 0) {
    fazer.push('Revise cada suspeita de enfraquecimento de testes: algumas podem ser mudanças legítimas, e quem decide é uma pessoa.');
  }
  if (r.independentes?.suspeitas > 0) {
    fazer.push('Revise cada suspeita das verificações independentes: dependência importada e não declarada, import para arquivo inexistente, nome importado que o pacote não exporta, alegação contrariada, implementação simulada sem prova e dado fixado podem ser trabalho que só parece pronto.');
  }
  if (r.independentes?.criterios.resultados.some((x) => x.situacao === 'falhou')) {
    fazer.push('Um critério de aceitação executável falhou: o comportamento exigido pela especificação não foi entregue. Corrija o código; não afrouxe o critério.');
  }
  if (inv?.sinais?.total > 0) {
    fazer.push('Olhe os sinais de implementação incompleta ou simulada: funções vazias, "não implementado", marcadores e dados de mentira em código de produção podem ser trabalho que só parece pronto.');
  }
  if (r.esteira?.achados?.some((a) => ['comprovado', 'suspeito', 'inconclusivo'].includes(a.classe))) {
    fazer.push('Revise os achados comprovados, suspeitos e inconclusivos da esteira de publicação: eles podem estar fazendo falhas parecerem sucesso. Os informativos e legítimos só estão listados.');
  }
  if (r.decisao === 'aprovado') {
    fazer.push('Leia a seção de lacunas e a de itens não verificados antes de publicar. Aprovado vale só para o escopo descrito aqui.');
  }
  if (fazer.length === 0) fazer.push('Nada a fazer com este comando além de ler o resultado.');
  L.push(...lista(fazer));

  if (r.configuracao) {
    const c = r.configuracao;
    L.push('## Configuração usada', '');
    L.push(c.arquivo ? `Arquivo: \`${c.arquivo}\` (sha256 \`${c.sha256}\`).` : 'Não há contraprova.json: valem a linha de comando e os padrões do motor.', '');
    L.push('| Configuração | Valor | Origem |', '|---|---|---|');
    const v = c.valores;
    L.push(`| comando de teste | ${v.comandoDeTeste.valor ? `\`${v.comandoDeTeste.valor}\`` : 'nenhum'} | ${v.comandoDeTeste.origem} |`);
    L.push(`| tempo limite (segundos) | ${v.tempoLimiteSegundos.valor} | ${v.tempoLimiteSegundos.origem} |`);
    L.push(`| defeitos introduzidos | ${v.mutantes.valor} | ${v.mutantes.origem} |`);
    if (v.unidades) {
      const porUnidade = Object.entries(v.unidades.valor).map(([c, x]) => `\`${c}\`: \`${x.comandoDeTeste}\``).join('; ');
      L.push(`| comando por unidade | ${porUnidade} | ${v.unidades.origem} |`);
    }
    if (v.criterios) L.push(`| critérios de aceitação executáveis | ${v.criterios.valor.map((n) => `\`${n}\``).join(', ')} | ${v.criterios.origem} |`);
    L.push(`| variáveis de ambiente extras | ${v.ambiente.valor.length ? v.ambiente.valor.map((n) => `\`${n}\``).join(', ') : 'nenhuma'} | ${v.ambiente.origem} |`, '');
    if (c.aviso) L.push(`**${c.aviso}**`, '');
  }

  if (inv) {
    L.push('## Investigação (alegações do projeto, não executadas)', '');
    L.push(
      `- Ecossistemas reconhecidos: ${inv.ecossistemas.length ? inv.ecossistemas.join(', ') : 'nenhum'}.`,
      `- Comando de teste detectado: ${inv.comandoDeTeste ? `\`${inv.comandoDeTeste.comando}\` (${inv.comandoDeTeste.origem})` : 'nenhum'}.`,
      `- Git: ${inv.git.ativo ? `sim${inv.git.arvoreSuja ? ', com alterações não commitadas' : ''}` : 'não detectado'}.`,
      ...inv.observacoes.map((o) => `- ${o}`),
      '',
    );
    if (inv.inventario.length > 0) {
      L.push('| Arquivo de teste | Testes (estimado) | Ignorados | Asserções reconhecidas |', '|---|---|---|---|');
      for (const a of inv.inventario) {
        L.push(`| \`${a.arquivo}\` | ${a.testes} | ${a.ignorados} | ${a.assercoes}${a.semAssercao ? ' (nenhuma: suspeito)' : ''} |`);
      }
      L.push('');
    }
  }

  if (r.ecossistemas) L.push(...secaoDeEcossistemas(r.ecossistemas));
  if (r.unidades) L.push(...secaoDeUnidades(r));

  if (inv?.sinais) {
    const s = inv.sinais;
    L.push('## Sinais a investigar (implementação incompleta ou simulada)', '');
    L.push(`Natureza: ${s.natureza}. Estes sinais não bloqueiam nem aprovam nada: são pistas para uma pessoa (ou o agente) olhar.`, '');
    if (s.total === 0) L.push('Nenhum sinal encontrado pelas regras desta versão. Isso não prova que não há implementação incompleta.', '');
    else {
      L.push(`Total: ${s.total}${s.omitidos > 0 ? ` (${s.omitidos} não listado(s) por causa do limite)` : ''}.`, '');
      for (const i of s.itens) L.push(`- \`${i.arquivo}:${i.linha}\` (${TIPOS_DE_SINAL[i.tipo]}): \`${i.trecho}\``);
      L.push('');
    }
    L.push(...s.limites.map((l) => `- Limite: ${l}`), '');
  }

  if (r.prova?.porUnidade) {
    L.push('## Prova de eficácia dos testes', '', 'A prova foi feita por unidade, cada uma com a própria cópia, a própria sentinela e o próprio orçamento de defeitos: veja a seção de cada unidade. Os números abaixo somam as unidades.', '');
    const s = r.prova.resumo;
    L.push(`Soma: ${s.total} defeito(s); válidos: ${s.validos}; detectados: ${s.detectados}; não detectados: ${s.naoDetectados}; tempo esgotado: ${s.tempoEsgotado}; inválidos: ${s.invalidos}; erros: ${s.erros}.`, '');
  } else if (r.prova) {
    L.push(...linhasDaProva(r.prova, '##'));
  }

  if (r.esteira) L.push(...secaoDaEsteira(r.esteira));

  if (r.ciclo) L.push(...secaoDoCiclo(r.ciclo));

  if (r.historico) L.push(...secaoDoHistorico(r.historico));

  if (r.baseEscolhida && !r.comparacao) {
    L.push('## Base da comparação', '', `Base: ${r.baseEscolhida.explicacao}.`, '');
  }

  if (r.comparacao) {
    L.push(`## Comparação com a base${r.comparacao.base ? ` "${r.comparacao.base}"` : ''}`, '');
    if (!r.comparacao.ok) {
      L.push(`Não foi possível: ${r.comparacao.erro}`, '');
    } else {
      L.push(`Natureza: ${r.comparacao.natureza}.`, '');
      if (r.baseEscolhida) L.push(`Base: ${r.baseEscolhida.explicacao}.`, '');
      if (r.comparacao.suspeitas.length === 0) L.push('Nenhuma suspeita encontrada pelas regras desta versão.', '');
      for (const s of r.comparacao.suspeitas) {
        L.push(`- ${s.classe ? `**${s.classe}**, ` : ''}\`${s.arquivo}\`: ${s.descricao}${s.motivoDaClasse ? ` (${s.motivoDaClasse})` : ''}`);
        for (const e of s.evidencia) L.push(`  - \`${e.replace(/`/g, "'")}\``);
      }
      L.push('', ...r.comparacao.limites.map((l) => `- Limite: ${l}`), '');
    }
  }

  if (r.independentes) L.push(...secaoDeIndependentes(r.independentes));

  if (r.seguranca) {
    const x = r.seguranca;
    L.push('## Segurança desta execução', '', `**${x.aviso}**`, '');
    L.push(
      x.ambiente.modo === 'herdado'
        ? '- Ambiente: o código do projeto herdou todo o ambiente do usuário (--herdar-ambiente), inclusive variáveis com chaves e tokens.'
        : '- Ambiente: o código do projeto recebeu só a lista permitida de variáveis (caminhos, pastas temporárias, idioma) e as declaradas em "ambiente" no contraprova.json.',
    );
    if (x.ambiente.repassadosAlemDoPadrao.length > 0) {
      L.push(`- Variáveis repassadas fora da lista padrão (só os nomes): ${x.ambiente.repassadosAlemDoPadrao.map((n) => `\`${n}\``).join(', ')}.`);
    }
    const o = x.arquivosDeAmbienteOmitidos;
    const noConteiner = x.isolamento === true;
    L.push(
      o.total > 0
        ? `- Arquivos de ambiente não copiados para a pasta temporária da prova (${o.total}): ${o.nomes.map((n) => `\`${n}\``).join(', ')}. ${noConteiner ? 'A execução principal também usou uma cópia sem esses arquivos.' : 'A execução principal dos testes roda no projeto original e enxerga esses arquivos.'}`
        : '- Arquivos .env: nenhum foi omitido da cópia da prova (ou a prova não rodou).',
      '',
    );
  }

  if (r.isolamento) L.push(...secaoDeIsolamento(r.isolamento));

  if (r.execucoes.length > 0) {
    L.push('## Execuções registradas', '');
    L.push('A saída completa de cada execução está gravada localmente; o sha256 permite conferir que o arquivo não mudou depois.', '');
    const comUnidade = r.execucoes.some((e) => e.unidade);
    L.push(`| Id | Tipo |${comUnidade ? ' Unidade |' : ''} Código | Duração | Saída completa | sha256 |`, `|---|---|${comUnidade ? '---|' : ''}---|---|---|---|`);
    for (const e of r.execucoes) {
      const cod = e.tempoEsgotado ? 'tempo esgotado' : String(e.codigoDeSaida);
      L.push(`| ${e.id} | ${e.tipo} |${comUnidade ? ` ${e.unidade ? (e.unidade === '.' ? `raiz (${e.ecossistema})` : `\`${e.unidade}\` (${e.ecossistema})`) : '-'} |` : ''} ${cod} | ${formatarDuracao(e.duracaoMs)} | \`${e.arquivoDeSaida}\` | \`${e.sha256DaSaida.slice(0, 16)}...\` |`);
    }
    L.push('', r.observacaoSobreSaidas, '');
  }

  L.push('## Política aplicada', '', `${POLITICA_PADRAO.nome}: ${POLITICA_PADRAO.natureza}.`, '', ...POLITICA_PADRAO.regras.map((x) => `- ${x}`), '');
  L.push('## Ambiente', '');
  L.push(
    `- Motor: contraprova ${r.motor.versao}`,
    `- Node.js: ${r.ambiente.node} em ${r.ambiente.plataforma}/${r.ambiente.arquitetura}`,
    `- Gerado em: ${r.geradoEm}`,
    ...(r.ambiente.git.ativo ? [`- Commit: ${r.ambiente.git.commit ?? 'desconhecido'}${r.ambiente.git.arvoreSuja ? ' (árvore com alterações)' : ''}`] : []),
    '',
  );
  return L.join('\n');
}

/** Grava relatorio.json e relatorio.md e devolve o sha256 de cada um (o histórico guarda os dois). */
export function gravarRelatorio(dirSaida, json) {
  fs.mkdirSync(dirSaida, { recursive: true });
  const textoJson = `${JSON.stringify(json, null, 2)}\n`;
  const textoMd = montarMarkdown(json);
  fs.writeFileSync(path.join(dirSaida, 'relatorio.json'), textoJson, 'utf8');
  fs.writeFileSync(path.join(dirSaida, 'relatorio.md'), textoMd, 'utf8');
  const sha = (t) => createHash('sha256').update(t).digest('hex');
  return { json: sha(textoJson), md: sha(textoMd) };
}
