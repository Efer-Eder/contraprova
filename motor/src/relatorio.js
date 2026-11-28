import fs from 'node:fs';
import path from 'node:path';
import { FRASE_DE_AUTORIDADE, NIVEL_DE_AUTORIDADE, POLITICA_PADRAO } from './decidir.js';
import { resumirMutantes } from './provar.js';
import { TIPOS_DE_SINAL } from './sinais.js';
import { formatarDuracao } from './util.js';

export const VERSAO_DO_ESQUEMA = 1;

export const AVISO_DE_ISOLAMENTO =
  'O código analisado continua rodando com as permissões do usuário, com acesso à rede, ao disco e a serviços. ' +
  'Filtrar o ambiente e não copiar arquivos .env reduz o risco, não o elimina. Isto não é isolamento.';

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
    escopo: c.escopo ?? null,
    seguranca: c.ambienteDoFilho
      ? {
          isolamento: false,
          aviso: AVISO_DE_ISOLAMENTO,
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

function secaoDeEcossistemas(e) {
  const L = ['## Ecossistemas', ''];
  if (e.reconhecidos.length === 0 && e.reconhecidosPeloNome.length === 0) {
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
        `Os testes de ${nao.map((x) => x.nome).join(', ')} NÃO foram executados: nesta versão um único comando de teste roda. Isso impede afirmar algo sobre o código desse(s) ecossistema(s), e a prova de eficácia não introduziu defeitos nele(s).`,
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

export function montarMarkdown(r) {
  const L = [];
  L.push('# Relatório do Contraprova', '');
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
    verificado.push(`Execução real do comando \`${e.comando}\`: ${tempo}, em ${formatarDuracao(e.duracaoMs)}.`);
  }
  if (r.prova?.executada) {
    const s = r.prova.resumo;
    verificado.push(
      `Prova de eficácia: ${s.total} defeito(s) simples introduzido(s) numa cópia do projeto, um por vez. Válidos: ${s.validos}; detectados: ${s.detectados}; não detectados: ${s.naoDetectados}; tempo esgotado (não conta como detectado): ${s.tempoEsgotado}; inválidos (o código alterado nem carregou): ${s.invalidos}; erros: ${s.erros}.`,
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
  if (r.comparacao?.ok && r.comparacao.suspeitas.length > 0) {
    fazer.push('Revise cada suspeita de enfraquecimento de testes: algumas podem ser mudanças legítimas, e quem decide é uma pessoa.');
  }
  if (inv?.sinais?.total > 0) {
    fazer.push('Olhe os sinais de implementação incompleta ou simulada: funções vazias, "não implementado", marcadores e dados de mentira em código de produção podem ser trabalho que só parece pronto.');
  }
  if (r.esteira?.achados?.length > 0) {
    fazer.push('Revise os avisos da esteira de publicação: eles podem estar fazendo falhas parecerem sucesso.');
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

  if (r.prova) {
    L.push('## Prova de eficácia dos testes', '');
    if (!r.prova.executada) {
      L.push(`Não rodou: ${r.prova.motivoInconclusivo ?? 'motivo não registrado'}`, '');
    } else {
      L.push(
        'Defeitos simples foram introduzidos, um de cada vez, numa cópia temporária do projeto (apagada ao final). O projeto original não foi alterado. A seleção é por regra fixa e é só uma amostra.',
        '',
      );
      const e = r.prova.escopo;
      if (e) {
        const cod = (ps) => ps.map((p) => `\`${p}\``).join(', ');
        L.push(`Regra de escopo: \`${e.regra}\`. ${e.descricao}`, '', `- Pastas com pontos de mutação: ${cod(e.pastas) || 'nenhuma'}.`);
        if (e.despriorizadas?.length) L.push(`- Despriorizadas: ${cod(e.despriorizadas)}.`);
        if (e.ignoradas?.length) L.push(`- Fora do escopo: ${cod(e.ignoradas)}.`);
        L.push('');
      }
      L.push('| # | Arquivo e linha | Troca | Resultado |', '|---|---|---|---|');
      for (const m of r.prova.mutantes) L.push(`| ${m.id} | \`${m.arquivo}:${m.linha}\` | \`${m.troca.replace(/\|/g, '\\|')}\` | ${m.resultado} |`);
      L.push('');
      const o = r.prova.orcamento;
      if (o) {
        L.push(
          `Defeitos usados: ${o.utilizados} de ${o.candidatos} pontos possíveis (pedido: ${o.solicitado}; padrão: ${o.padrao}).${o.reduzido ? ' **Critério reduzido: a decisão nunca é aprovada.**' : ''}`,
          '',
        );
      }
      if (r.prova.sentinela) {
        L.push(
          `Sentinela (a cópia regravada sem nenhuma mudança): ${r.prova.sentinela.passou ? 'passou' : 'NÃO passou'}. ` +
            `Execução base de novo no fim: ${r.prova.baseFinal ? (r.prova.baseFinal.passou ? 'passou' : 'NÃO passou') : 'não rodou'}.`,
          '',
        );
      }
      if (r.prova.invalidaPor) L.push(`**Prova invalidada:** ${r.prova.invalidaPor}`, '');
      const lacunas = r.prova.mutantes.filter((m) => m.resultado === 'não detectado');
      const esgotados = r.prova.mutantes.filter((m) => m.resultado === 'tempo esgotado');
      const invalidos = r.prova.mutantes.filter((m) => m.resultado === 'inválido');
      L.push('### Lacunas (defeitos que os testes não detectaram)', '');
      L.push(
        ...lista(
          lacunas.map(
            (m) => `\`${m.arquivo}:${m.linha}\`: \`${m.linhaOriginal}\` virou \`${m.linhaMutada}\` e os testes continuaram passando.`,
          ),
        ),
      );
      if (esgotados.length > 0) {
        L.push('### Tempo esgotado (possível defeito detectado por travamento, não comprovado)', '');
        L.push(
          ...lista(
            esgotados.map(
              (m) => `\`${m.arquivo}:${m.linha}\`: \`${m.linhaOriginal}\` virou \`${m.linhaMutada}\` e a execução não terminou. Pode ser um laço infinito real, mas isso não conta como detectado.`,
            ),
          ),
        );
      }
      if (invalidos.length > 0) {
        L.push('### Inválidos (o código alterado nem carregou)', '');
        L.push(
          ...lista(
            invalidos.map(
              (m) => `\`${m.arquivo}:${m.linha}\`: \`${m.troca}\`. Sinal na saída: \`${(m.motivoInvalido ?? '').replace(/\`/g, "'")}\`. Não conta a favor nem contra os testes.`,
            ),
          ),
        );
      }
    }
  }

  if (r.esteira) {
    L.push('## Esteira de publicação', '', `Método: ${r.esteira.metodo}.`, '', ...lista(
      r.esteira.achados.map((a) => `${a.arquivo ? `\`${a.arquivo}${a.linha ? `:${a.linha}` : ''}\`: ` : ''}${a.mensagem}`),
    ));
    L.push(r.esteira.autoridade, '');
  }

  if (r.comparacao) {
    L.push(`## Comparação com a base${r.comparacao.base ? ` "${r.comparacao.base}"` : ''}`, '');
    if (!r.comparacao.ok) {
      L.push(`Não foi possível: ${r.comparacao.erro}`, '');
    } else {
      L.push(`Natureza: ${r.comparacao.natureza}.`, '');
      if (r.comparacao.suspeitas.length === 0) L.push('Nenhuma suspeita encontrada pelas regras desta versão.', '');
      for (const s of r.comparacao.suspeitas) {
        L.push(`- \`${s.arquivo}\`: ${s.descricao}`);
        for (const e of s.evidencia) L.push(`  - \`${e.replace(/`/g, "'")}\``);
      }
      L.push('', ...r.comparacao.limites.map((l) => `- Limite: ${l}`), '');
    }
  }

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
    L.push(
      o.total > 0
        ? `- Arquivos de ambiente não copiados para a pasta temporária da prova (${o.total}): ${o.nomes.map((n) => `\`${n}\``).join(', ')}. A execução principal dos testes roda no projeto original e enxerga esses arquivos.`
        : '- Arquivos .env: nenhum foi omitido da cópia da prova (ou a prova não rodou).',
      '',
    );
  }

  if (r.execucoes.length > 0) {
    L.push('## Execuções registradas', '');
    L.push('A saída completa de cada execução está gravada localmente; o sha256 permite conferir que o arquivo não mudou depois.', '');
    L.push('| Id | Tipo | Código | Duração | Saída completa | sha256 |', '|---|---|---|---|---|---|');
    for (const e of r.execucoes) {
      const cod = e.tempoEsgotado ? 'tempo esgotado' : String(e.codigoDeSaida);
      L.push(`| ${e.id} | ${e.tipo} | ${cod} | ${formatarDuracao(e.duracaoMs)} | \`${e.arquivoDeSaida}\` | \`${e.sha256DaSaida.slice(0, 16)}...\` |`);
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

export function gravarRelatorio(dirSaida, json) {
  fs.mkdirSync(dirSaida, { recursive: true });
  fs.writeFileSync(path.join(dirSaida, 'relatorio.json'), `${JSON.stringify(json, null, 2)}\n`, 'utf8');
  fs.writeFileSync(path.join(dirSaida, 'relatorio.md'), montarMarkdown(json), 'utf8');
}
