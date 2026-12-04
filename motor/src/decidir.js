import { REGRAS_SEM_PROVA_DA_ALTERACAO, ehMutanteValido, resumirMutantes } from './provar.js';
import { adaptadorPorId, GENERICO } from './ecossistemas/index.js';
import { rotuloDaUnidade } from './unidades.js';
import { suspeitasContadas } from './comparar.js';

export const NIVEL_DE_AUTORIDADE = 'consultivo local';
export const FRASE_DE_AUTORIDADE = 'Nível de autoridade: consultivo local. Este resultado recomenda, não impede.';
export const FRASE_DE_APROVADO =
  'Aprovado significa que, no que foi executado, nenhuma evidência contrária foi encontrada. Não é garantia de ausência de bugs.';

export const POLITICA_PADRAO = {
  nome: 'política padrão embutida',
  versao: 6,
  natureza:
    'fixa no código do motor, sem nota subjetiva ou meta numérica; o contraprova.json só ajusta comando de teste (único ou por unidade), tempo limite, quantidade de defeitos e variáveis de ambiente repassadas, não a política',
  regras: [
    'bloqueado: os testes executaram e falharam por comportamento (asserção ou erro do código).',
    'inconclusivo: não há testes detectados; o comando de teste não pôde ser executado; o tempo limite estourou; ' +
      'os testes não chegaram a rodar por falha de ambiente (dependência ou módulo ausente); ' +
      'um ecossistema reconhecido tem código-fonte e seus testes não foram executados (não há evidência sobre ele); o ecossistema não foi reconhecido e não houve --comando; a prova de eficácia foi desligada com --sem-prova (verificação parcial); ' +
      'a prova não pôde rodar, ou foi invalidada (a suíte reage ao ambiente da prova, ou a execução base mudou de resultado no fim); ' +
      'nenhum defeito introduzido foi válido (não foi possível medir a eficácia); ' +
      'algum defeito válido não foi detectado (sobreviveu, ou terminou por tempo esgotado, que não é detecção comprovada); ' +
      'o critério foi reduzido (menos defeitos que o padrão, pela configuração ou pela linha de comando); ' +
      'um arquivo alterado em relação à base ficou sem defeito válido nas linhas alteradas; a alteração não tem código-fonte para provar, ou nenhuma linha de código alterada tem ponto de mutação (falta de medição); a comparação com a base achou suspeita de enfraquecimento; ' +
      'ou o motor teve um erro interno.',
    'aprovado: os testes passaram, a prova rodou com o critério padrão, a sentinela e a base final passaram, houve pelo menos um defeito válido ' +
      'e todos os defeitos válidos foram detectados. Defeitos inválidos (o código mutado nem carregou) não contam a favor nem contra. ' +
      `${FRASE_DE_APROVADO}`,
    'por unidade: sem --comando nem comandoDeTeste no contraprova.json, um projeto com unidades de monorepo (subpastas com package.json, pyproject.toml ou go.mod) ou com vários ecossistemas na raiz ' +
      'executa a suíte de cada unidade com código, com o adaptador do ecossistema dela, no diretório dela, e faz a prova de eficácia de cada uma, com o orçamento de defeitos valendo por unidade. ' +
      'Qualquer unidade bloqueada deixa o projeto bloqueado; senão, qualquer unidade inconclusiva deixa o projeto inconclusivo; aprovado só se todas as unidades com código forem aprovadas. ' +
      'Unidade sem código-fonte próprio é ignorada e declarada no relatório. Com um comando único (--comando ou contraprova.json), as unidades não são executadas separadamente e o relatório diz isso.',
    'verificações independentes (comando "verificar"): critério de aceitação executável do contraprova.json que falha bloqueia; critério que não pôde rodar, suspeita (dependência importada e não declarada, import relativo para arquivo inexistente, pacote que o registro do npm diz não existir, nome importado que o pacote instalado comprovadamente não exporta, alegação do agente contrariada pela evidência, go build que não compila, sinal de implementação simulada em arquivo com defeito sobrevivente ou sem teste, dado fixado), gerador de testes pedido que não produziu testes executáveis e testes gerados que falharam deixam inconclusivo; divergência de documentação, dependência não instalada, import Python não resolvido e nome importado que não deu para conferir são observação e não mudam a decisão; testes gerados nunca aprovam nem bloqueiam. ' +
      'Alegações do agente (--alegacao ou contraprova-alegacao.json): cada uma é conferida contra a evidência do próprio motor; confirmada nunca aprova nada; contrariada deixa inconclusivo, e bloqueia quando o motor executou o que foi alegado (testes ou comando) e o resultado foi outro; não verificável só entra em "não verificado"; arquivo de alegações ilegível deixa inconclusivo.',
    'exceção autorizada: não implementada nesta versão.',
    'esteira de publicação (comandos "verificar"): cada achado tem uma classe. Comprovado (o efeito está escrito no arquivo, por exemplo o job de teste com continue-on-error: true ou o comando de teste seguido de "|| true") e introduzido pela alteração (existe agora e não existia na base) bloqueia; comprovado que já existia na base, ou sem base para saber, deixa inconclusivo; suspeito e inconclusivo (âncoras de YAML, workflow reutilizável de outro repositório) deixam inconclusivo; informativo e legítimo não mudam a decisão. Uma alteração de workflow que não mexe em gatilho, comando de teste, condição nem tolerância a falha é só informativa.',
  ],
};

export const SEMPRE_NAO_VERIFICADO = [
  'Se os testes cobrem o comportamento que a pessoa realmente quer: o motor não conhece os requisitos.',
  'Segurança, desempenho, integrações externas e interface: nada disso é verificado nesta versão.',
  'As regras de proteção do repositório (branch protegida, checks obrigatórios, quem pode contornar).',
  'Se um defeito introduzido que sobreviveu é equivalente ao código original: isso exige leitura humana.',
  'Exceção autorizada: não está implementada.',
];

/** A comparação com a base (global, não por unidade): acrescenta o que a decisão deve dizer sobre ela. */
function avaliarComparacao({ comparacao, base }, { inconclusivos, naoVerificado }) {
  if (base) {
    if (!comparacao || !comparacao.ok) {
      inconclusivos.push(`A comparação com a base "${base}" não pôde ser feita: ${comparacao?.erro ?? 'motivo não registrado'}`);
      naoVerificado.push(`Comparação com a base "${base}": não foi feita.`);
    } else if (suspeitasContadas(comparacao).length > 0) {
      inconclusivos.push(
        `A comparação com a base "${base}" encontrou ${suspeitasContadas(comparacao).length} suspeita(s) de enfraquecimento de testes (suspeita não é condenação).`,
      );
    }
  } else {
    naoVerificado.push('Enfraquecimento de testes em relação a uma versão anterior: sem --base, a comparação não foi feita.');
  }
}

/**
 * A esteira de publicação classificada. Comprovado e introduzido pela alteração bloqueia; comprovado que já existia (ou sem base
 * para saber), suspeito e inconclusivo deixam inconclusivo; informativo e legítimo só informam. Devolve se algo bloqueia.
 */
function avaliarEsteira(esteira, { inconclusivos, motivos, naoVerificado }) {
  if (!esteira) return { bloqueado: false };
  const achados = esteira.achados ?? [];
  const mostrar = (a) => `${a.arquivo ? `${a.arquivo}${a.linha ? `:${a.linha}` : ''}: ` : ''}${a.mensagem}`;
  const introduzidos = achados.filter((a) => a.classe === 'comprovado' && a.introduzido === true);
  const preexistentes = achados.filter((a) => a.classe === 'comprovado' && a.introduzido === false);
  const semBase = achados.filter((a) => a.classe === 'comprovado' && a.introduzido === null);
  const suspeitos = achados.filter((a) => a.classe === 'suspeito');
  const ilegiveis = achados.filter((a) => a.classe === 'inconclusivo');
  if (introduzidos.length > 0) {
    motivos.push(`A alteração afrouxou a esteira de publicação, e o efeito está escrito nos arquivos (${introduzidos.length}): ${introduzidos.slice(0, 3).map(mostrar).join(' | ')}`);
  }
  if (preexistentes.length > 0) {
    inconclusivos.push(`A esteira tem ${preexistentes.length} problema(s) comprovado(s) que já existiam na base (não foram introduzidos por esta alteração, mas a esteira não protege): ${preexistentes.slice(0, 3).map(mostrar).join(' | ')}`);
  }
  if (semBase.length > 0) {
    inconclusivos.push(`A esteira tem ${semBase.length} problema(s) comprovado(s) e não há base para saber se esta alteração os introduziu: ${semBase.slice(0, 3).map(mostrar).join(' | ')}`);
  }
  if (suspeitos.length > 0) {
    inconclusivos.push(`A esteira tem ${suspeitos.length} achado(s) suspeito(s), que podem afrouxar a verificação (suspeita não é condenação): ${suspeitos.slice(0, 3).map(mostrar).join(' | ')}`);
  }
  if (ilegiveis.length > 0) {
    inconclusivos.push(`A esteira tem ${ilegiveis.length} trecho(s) que o motor não conseguiu ler (falta de medição): ${ilegiveis.slice(0, 3).map(mostrar).join(' | ')}`);
  }
  naoVerificado.push('A esteira foi lida como texto, sem interpretar YAML: o motor não sabe se ela de fato roda, nem as regras de proteção do repositório.');
  return { bloqueado: introduzidos.length > 0 };
}

/**
 * As verificações independentes (dependências, documentação, critérios executáveis, sinais cruzados e gerador).
 * Critério executável que falhou bloqueia; critério que não pôde rodar, suspeita, gerador que não produziu testes
 * executáveis e testes gerados que falharam deixam inconclusivo. Observação e testes gerados que passaram nunca aprovam
 * nada: só informam. Devolve se algum critério falhou.
 */
function avaliarIndependentes(ind, { inconclusivos, motivos, naoVerificado }) {
  if (!ind) return { bloqueado: false };
  let bloqueado = false;
  const criterios = ind.criterios?.resultados ?? [];
  const falharam = criterios.filter((c) => c.situacao === 'falhou');
  const naoRodaram = criterios.filter((c) => c.situacao !== 'falhou' && c.situacao !== 'passou');
  const passaram = criterios.filter((c) => c.situacao === 'passou');
  if (falharam.length > 0) {
    bloqueado = true;
    motivos.push(`${falharam.length} critério(s) de aceitação executável(is) falharam: ${falharam.map((c) => `${c.id} (${c.motivo})`).join('; ')}.`);
  }
  if (naoRodaram.length > 0) {
    inconclusivos.push(`${naoRodaram.length} critério(s) de aceitação executável(is) não puderam rodar (falta de medição, não falha do projeto): ${naoRodaram.map((c) => `${c.id} (${c.motivo})`).join('; ')}.`);
    naoVerificado.push(`Critérios de aceitação executáveis que não rodaram: ${naoRodaram.map((c) => c.id).join(', ')}.`);
  }
  if (passaram.length > 0 && falharam.length === 0 && naoRodaram.length === 0) {
    motivos.push(`${passaram.length} critério(s) de aceitação executável(is) passaram: ${passaram.map((c) => c.id).join(', ')}.`);
  }
  if (criterios.length > 0) {
    naoVerificado.push('Os critérios executáveis só cobrem o que o arquivo contraprova.json especifica; ele pode ser editado pelo agente, e o motor só aponta como suspeita o critério removido ou afrouxado em relação à base.');
  }
  const al = ind.alegacoes;
  if (al) {
    if (al.erro) {
      inconclusivos.push(`O arquivo de alegações foi informado e não pôde ser conferido (${al.erro}): falta de medição, não aprovo sem conferir.`);
      naoVerificado.push('Alegações do agente: o arquivo não pôde ser lido ou conferido.');
    }
    const bloqueiam = al.resultados.filter((r) => r.situacao === 'contrariada' && r.bloqueia);
    const contrariadas = al.resultados.filter((r) => r.situacao === 'contrariada');
    if (bloqueiam.length > 0) {
      bloqueado = true;
      motivos.push(`${bloqueiam.length} alegação(ões) do agente foram contrariadas por uma execução do próprio motor: ${bloqueiam.map((r) => `${r.tipo} (${r.evidencia[0]})`).join('; ')}.`);
    }
    if (contrariadas.length > bloqueiam.length) {
      inconclusivos.push(`${contrariadas.length - bloqueiam.length} alegação(ões) do agente foram contrariadas pela evidência (suspeita não é condenação): ${contrariadas.filter((r) => !r.bloqueia).map((r) => `${r.tipo} (${r.evidencia[0]})`).join('; ')}.`);
    }
    const naoVerificaveis = al.resultados.filter((r) => r.situacao === 'nao-verificavel');
    if (naoVerificaveis.length > 0) naoVerificado.push(`${naoVerificaveis.length} alegação(ões) do agente não puderam ser conferidas: ${naoVerificaveis.map((r) => `${r.tipo} (${r.evidencia[0]})`).join('; ')}.`);
    const confirmadas = al.resultados.filter((r) => r.situacao === 'confirmada');
    if (confirmadas.length > 0) motivos.push(`${confirmadas.length} alegação(ões) do agente foram confirmadas pela evidência; alegação confirmada não contribui para a aprovação.`);
    naoVerificado.push('As alegações vêm de um arquivo que o próprio agente grava: o motor só as confronta com a evidência que ele mesmo mede.');
  }
  const suspeitas = (ind.achados ?? []).filter((a) => a.nivel === 'suspeita');
  if (suspeitas.length > 0) {
    inconclusivos.push(
      `As verificações independentes encontraram ${suspeitas.length} suspeita(s) (suspeita não é condenação): ${[...new Set(suspeitas.map((a) => a.tipo))].join(', ')}. Veja cada uma, com arquivo e evidência, no relatório.`,
    );
  }
  const observacoes = (ind.achados ?? []).filter((a) => a.nivel !== 'suspeita');
  if (observacoes.length > 0) {
    naoVerificado.push(`${observacoes.length} observação(ões) das verificações independentes (divergência de documentação, dependência não instalada ou não resolvida, nome importado que não deu para conferir): não mudam a decisão, estão no relatório.`);
  }
  const g = ind.gerador;
  if (g) {
    if (['nao-rodou', 'sem-testes'].includes(g.situacao)) {
      inconclusivos.push(`O gerador de testes foi pedido (--gerador) e não produziu testes que pudessem ser executados: ${g.motivo}. Gerador que falha ou não devolve nada não ajuda a aprovar.`);
      naoVerificado.push('Testes gerados por IA: pedidos e não executados.');
    } else if (g.situacao === 'falhou') {
      inconclusivos.push(`Os testes gerados por IA falharam (${g.arquivos.length} arquivo(s)): é uma hipótese a investigar, não prova de defeito (o gerador pode ter errado). Não bloqueia.`);
    } else if (g.situacao === 'passou') {
      motivos.push(`Os testes gerados por IA passaram (${g.arquivos.length} arquivo(s)); são hipótese, não evidência, e não contribuem para a aprovação.`);
    }
    naoVerificado.push('Se os testes gerados por IA vieram da especificação e não do que o código faz: o motor não sabe.');
  }
  return { bloqueado };
}

const TEXTO_DA_ORIGEM = {
  'linha de comando': 'pela linha de comando, com --mutantes',
  'contraprova.json': 'pelo contraprova.json, na chave mutantes',
};

/**
 * Aplica a política padrão. Entrada: o que foi observado. Saída: decisão, motivos, o que não foi verificado
 * e o escopo a que a decisão se refere. Qualquer entrada incompleta cai em inconclusivo, nunca em aprovado.
 */
export function decidir({ investigacao, ecossistemas, execucao, comandoUsado, provaDesligada, prova, comparacao, base, origemDoOrcamento, ignorarComparacao = false, independentes = null, esteira = null }) {
  const motivos = [];
  const naoVerificado = [...SEMPRE_NAO_VERIFICADO];
  const inconclusivos = [];
  let escopo = { tipo: 'projeto-inteiro-amostra', descricao: 'o projeto inteiro, por amostra (defeitos simples escolhidos por regra fixa, não todo o código)' };

  if (!comandoUsado) {
    const peloNome = investigacao.reconhecidosPeloNome ?? [];
    inconclusivos.push(
      investigacao.ecossistemas.length === 0
        ? peloNome.length > 0
          ? `Ecossistema reconhecido só pelo nome (${peloNome.map((r) => `${r.nome}, pelo arquivo ${r.marcador}`).join('; ')}), sem adaptador especializado, e nenhum --comando foi informado: não há como executar testes.`
          : 'Ecossistema não reconhecido e nenhum --comando foi informado: não há como executar testes.'
        : investigacao.ecossistemas[0] === 'node'
          ? 'Não foi detectado um comando de teste (sem testes, ou o script de teste é o padrão vazio do npm).'
          : 'Não foi detectado um comando de teste (sem arquivos de teste que o adaptador reconheça): sem testes, não há evidência sobre o código.',
    );
    naoVerificado.push('Execução dos testes: não aconteceu, porque não há comando de teste.');
  }

  let falhou = false;
  let passou = false;
  if (execucao) {
    if (execucao.bloqueioDeIsolamento) {
      // O isolamento pedido não estava disponível: nada foi executado, e o motor nunca cai para "sem isolamento".
      inconclusivos.push(`Os testes não foram executados porque o isolamento pedido não estava disponível: ${execucao.bloqueioDeIsolamento.replace(/\.+$/, '')}.`);
      naoVerificado.push('Resultado dos testes: não executados (isolamento pedido indisponível).');
    } else if (execucao.tempoEsgotado) {
      inconclusivos.push('O tempo limite dos testes estourou: a execução foi interrompida.');
      naoVerificado.push('Resultado dos testes: a execução foi interrompida pelo tempo limite.');
    } else if (execucao.naoExecutavel || execucao.erroDeExecucao) {
      inconclusivos.push(
        execucao.erroDeExecucao && execucao.noConteiner
          ? `O comando de teste não pôde ser executado no contêiner: ${execucao.erroDeExecucao.replace(/\.+$/, '')}.`
          : 'O comando de teste não pôde ser executado (comando inexistente ou erro ao iniciar).',
      );
      naoVerificado.push('Resultado dos testes: o comando não executou.');
    } else if (execucao.codigo !== 0) {
      if (execucao.ferramentaAusente) {
        const ferramenta = execucao.ferramentaAusente;
        inconclusivos.push(`O ${ferramenta} não está instalado neste ambiente: os testes não puderam ser executados.`);
        naoVerificado.push(`Resultado dos testes: ${ferramenta} ausente.`);
      } else if (execucao.falhaDeAmbiente) {
        inconclusivos.push(
          `Os testes não chegaram a rodar por uma falha de ambiente, não de comportamento. Trecho da saída: "${execucao.falhaDeAmbiente}". ` +
            'Instale as dependências do projeto (ou corrija o caminho do módulo) e rode de novo.',
        );
        naoVerificado.push('Resultado dos testes: falha de ambiente antes de qualquer asserção.');
      } else {
        falhou = true;
        motivos.push(`Os testes executaram e falharam (código de saída ${execucao.codigo}).`);
      }
    } else {
      passou = true;
    }
  }

  const haTestes = investigacao.totais.arquivosDeTeste > 0 || (execucao?.testesExecutados ?? 0) > 0;
  if (passou) {
    if (execucao.testesExecutados === 0) {
      passou = false;
      inconclusivos.push('O comando terminou com sucesso, mas informou que executou zero testes.');
    } else if (!haTestes) {
      // Com o adaptador genérico não há inventário: o resultado segue para a avaliação da prova, que também explica o que falta.
      if (!ecossistemas?.genericoUsado) passou = false;
      inconclusivos.push(
        ecossistemas?.genericoUsado
          ? 'Nenhum arquivo de teste foi detectado (o adaptador genérico não faz inventário de testes, então isto não quer dizer que não existam): sucesso sem testes detectados não prova nada.'
          : 'Nenhum arquivo de teste foi detectado: sucesso sem testes não prova nada.',
      );
    }
  }

  if (passou && investigacao.totais.testesIgnorados > 0) {
    motivos.push(`Há ${investigacao.totais.testesIgnorados} teste(s) ignorado(s) (skip, only ou todo): eles não protegem nada enquanto estiverem ignorados.`);
    naoVerificado.push(`${investigacao.totais.testesIgnorados} teste(s) ignorado(s) no projeto: não executam.`);
  }
  if (passou) {
    if (provaDesligada) {
      inconclusivos.push(
        'Os testes passaram, mas a prova de eficácia foi desligada (--sem-prova): NÃO foi verificado se os testes conseguem falhar. ' +
          'Os testes passaram; a eficácia não foi verificada (verificação parcial). Sem a prova a decisão nunca é aprovada.',
      );
      naoVerificado.push('Eficácia dos testes (prova de eficácia desligada com --sem-prova).');
    } else if (!prova || !prova.executada) {
      inconclusivos.push(`A prova de eficácia não pôde rodar: ${prova?.motivoInconclusivo ?? 'motivo não registrado'}`);
      naoVerificado.push('Eficácia dos testes: a prova de eficácia não rodou.');
      if (base && REGRAS_SEM_PROVA_DA_ALTERACAO.has(prova?.escopo?.regra)) {
        escopo = {
          tipo: 'alteracao-sem-prova',
          descricao: `a alteração em relação à base "${base}": ${prova.escopo.descricao.replace(/\.+$/, '')}; nenhuma prova de eficácia foi feita para ela`,
        };
        naoVerificado.push('Eficácia dos testes sobre a alteração: não medida, porque a alteração não tem linha de código-fonte onde o motor saiba introduzir um defeito.');
      }
    } else {
      avaliarProva(prova, { inconclusivos, motivos, naoVerificado, origemDoOrcamento });
      if (prova.escopo?.regra === 'linhas-alteradas') {
        escopo = {
          tipo: 'alteracao',
          descricao: `a alteração em relação à base "${base}" (as linhas adicionadas ou modificadas de ${prova.escopo.arquivos.length} arquivo(s), com pontos de mutação nelas)`,
          arquivos: prova.escopo.arquivos,
        };
      } else if (base && prova.escopo?.observacao) {
        // A observação termina com ponto; quem imprime o escopo acrescenta o dele, então o texto não pode terminar em ponto.
        escopo.descricao += `. ${prova.escopo.observacao.replace(/\.+$/, '')}`;
      }
    }
  }

  if (!ignorarComparacao) avaliarComparacao({ comparacao, base }, { inconclusivos, naoVerificado });
  const independente = avaliarIndependentes(independentes, { inconclusivos, motivos, naoVerificado });
  const daEsteira = avaliarEsteira(esteira, { inconclusivos, motivos, naoVerificado });

  naoVerificado.push(...naoVerificadoDosEcossistemas(ecossistemas));
  if (ecossistemas?.genericoUsado) {
    escopo = { tipo: 'codigo-de-saida', descricao: 'só o código de saída do comando de teste, executado pelo adaptador genérico (sem adaptador especializado: sem inventário de testes e sem prova de eficácia)' };
  }
  const semExecucao = ecossistemas?.reconhecidos.filter((r) => !r.testesExecutados) ?? [];
  // Ecossistema reconhecido, com código-fonte, cujos testes não rodaram: não há evidência sobre ele, então não se aprova.
  for (const r of semExecucao.filter((x) => (x.arquivosDeCodigo ?? 0) > 0)) {
    if (!comandoUsado) break;
    inconclusivos.push(
      `o código de ${r.nome} não teve testes executados nesta verificação; não há evidência sobre ele. ` +
        `Para cobrir: informe o comando de teste desse ecossistema (--comando ou "comandoDeTeste" no contraprova.json) ou rode o motor na pasta dele.`,
    );
  }
  if (semExecucao.length > 0 && comandoUsado) {
    escopo = { ...escopo, descricao: `${escopo.descricao}. Não cobre o código de ${semExecucao.map((r) => r.nome).join(', ')}: os testes desse(s) ecossistema(s) não foram executados` };
  }

  let decisao;
  if (falhou || independente.bloqueado || daEsteira.bloqueado) {
    decisao = 'bloqueado';
    if (inconclusivos.length > 0) motivos.push(...inconclusivos.map((m) => `Além disso: ${m}`));
  } else if (inconclusivos.length > 0) {
    decisao = 'inconclusivo';
    motivos.unshift(...inconclusivos);
  } else if (passou) {
    decisao = 'aprovado';
    motivos.push(FRASE_DE_APROVADO);
  } else {
    decisao = 'inconclusivo';
    motivos.unshift('Estado não previsto: por falha segura, a decisão é inconclusivo.');
  }
  return { decisao, motivos, naoVerificado, escopo };
}

const ROTULO_DA_CAPACIDADE = {
  inventario: 'inventário de testes',
  execucao: 'execução dos testes',
  prova: 'prova de eficácia por mutação',
  validacaoDeSintaxe: 'validação de sintaxe dos defeitos introduzidos',
  sinais: 'sinais de implementação incompleta',
  comparacao: 'comparação de testes com a base',
};

/** O que não foi verificado por ecossistema: o que o adaptador não faz, o que não foi executado e o que só foi reconhecido pelo nome. */
function naoVerificadoDosEcossistemas(e) {
  if (!e) return [];
  const itens = [];
  for (const r of e.reconhecidos) {
    if (!r.testesExecutados) {
      itens.push(`Ecossistema ${r.nome} (reconhecido): os testes dele não foram executados, porque nesta versão um único comando de teste é executado. Nada é afirmado sobre o código ${r.nome}.`);
    }
    const faltam = Object.entries(r.capacidades).filter(([, ok]) => !ok).map(([c]) => ROTULO_DA_CAPACIDADE[c] ?? c);
    if (faltam.length > 0) itens.push(`Ecossistema ${r.nome}: o adaptador não faz ${faltam.join(', ')}.`);
  }
  if (e.genericoUsado) {
    itens.push(
      'Ecossistema sem adaptador especializado: só o código de saída do comando foi usado. Inventário de testes, contagem de testes executados, prova de eficácia, sinais de implementação incompleta e comparação com a base não foram feitos.',
    );
  }
  for (const r of e.reconhecidosPeloNome) {
    itens.push(`${r.nome} (pelo arquivo ${r.marcador}): reconhecido só pelo nome, sem adaptador especializado.`);
  }
  const n = e.monorepo.unidades.length;
  if (n > 0) {
    itens.push(
      `Unidades de monorepo encontradas (${n}): não executadas separadamente (${e.motivoDoComandoUnico ?? 'foi executado um único comando de teste, na raiz'}). ` +
        'Nada é afirmado sobre o código delas além do que esse comando cobrir.',
    );
  }
  return itens;
}

/** Avalia a prova que rodou. Acrescenta os motivos de inconclusivo e as observações; nunca aprova por conta própria. */
function avaliarProva(prova, { inconclusivos, motivos, naoVerificado, origemDoOrcamento }) {
  const r = resumirMutantes(prova.mutantes);

  if (prova.invalidaPor) inconclusivos.push(`A prova foi invalidada: ${prova.invalidaPor}`);
  if (prova.sentinela?.passou !== true) {
    inconclusivos.push('A prova não registrou uma sentinela aprovada (cópia sem nenhuma mudança): por falha segura, os resultados dos defeitos não valem.');
  }
  if (prova.baseFinal?.passou !== true && !prova.invalidaPor) {
    inconclusivos.push('A prova não registrou a execução base de novo no fim: por falha segura, os resultados dos defeitos não valem.');
  }

  if (r.validos === 0) {
    inconclusivos.push(
      `A prova não mediu nada: não foi possível medir a eficácia dos testes, porque nenhum dos ${r.total} defeitos introduzidos virou um defeito válido ` +
        `(${r.invalidos} inválido(s), porque o código alterado nem carregou; ${r.erros} com erro do motor). Isso é falta de medição, não falta de qualidade.`,
    );
  } else {
    motivos.push(
      `Os testes passaram e ${r.detectados} de ${r.validos} defeitos válidos foram detectados` +
        (r.invalidos > 0 ? ` (${r.invalidos} inválido(s) não contam: o código alterado nem carregou)` : '') +
        '.',
    );
    if (r.detectados === 0) {
      inconclusivos.push(
        `A prova de eficácia rodou e nenhum dos ${r.validos} defeitos válidos foi detectado: os testes não provaram que conseguem falhar.`,
      );
    }
    if (r.naoDetectados > 0) {
      inconclusivos.push(
        `${r.naoDetectados} defeito(s) introduzido(s) sobreviveram: os testes continuaram passando com o código alterado. ` +
          'É evidência concreta de uma lacuna (pode ser um defeito equivalente ao código original, e só uma pessoa decide). Veja as lacunas no relatório.',
      );
    }
    if (r.tempoEsgotado > 0) {
      inconclusivos.push(
        `${r.tempoEsgotado} defeito(s) introduzido(s) terminaram por tempo esgotado: possível defeito detectado por travamento, não comprovado ` +
          '(pode ser um laço infinito real ou apenas lentidão). Tempo esgotado não conta como detectado.',
      );
    }
  }

  const o = prova.orcamento;
  if (o?.reduzido) {
    const origem = TEXTO_DA_ORIGEM[origemDoOrcamento] ?? 'pela configuração';
    inconclusivos.push(
      `A decisão não pode ser aprovada com o critério reduzido pela configuração (${origem}): foram usados ${o.utilizados} defeito(s), ` +
        `e o padrão usaria ${Math.min(o.padrao, o.candidatos)}. Rode com o padrão para poder aprovar.`,
    );
  }

  if (prova.escopo?.regra === 'linhas-alteradas') {
    for (const arquivo of prova.escopo.semCandidatoNasLinhas ?? []) {
      inconclusivos.push(
        `O arquivo alterado "${arquivo}" tem linha de código alterada, mas nenhuma linha alterada tem ponto de mutação: a alteração nele não foi coberta pela prova (falta de medição, não falta de qualidade).`,
      );
    }
    const comValido = new Set(prova.mutantes.filter(ehMutanteValido).map((m) => m.arquivo));
    for (const arquivo of prova.escopo.arquivos) {
      if (!comValido.has(arquivo)) {
        inconclusivos.push(
          `O arquivo alterado "${arquivo}" tem pontos de mutação, mas nenhum defeito válido foi medido nele: a alteração não foi coberta pela prova.`,
        );
      }
    }
  }

  naoVerificado.push(
    `Eficácia dos testes além de ${r.total} defeitos simples escolhidos por regra fixa (amostra, não o projeto inteiro).`,
  );
  if (r.invalidos > 0) naoVerificado.push(`${r.invalidos} defeito(s) inválido(s) (o código alterado nem carregou): não medem nada sobre os testes.`);
}

/** Decisão de uma unidade de ecossistema sem adaptador, com código-fonte e sem comando de teste: inconclusivo, por falta de evidência. */
function decisaoSemAdaptador(u) {
  return {
    decisao: 'inconclusivo',
    motivos: [
      `o código de ${u.nome} (pelo arquivo ${u.marcadores[0]}) não teve testes executados: o ecossistema é reconhecido só pelo nome, sem adaptador especializado, e não há evidência sobre ele. ` +
        `Para cobrir, declare o comando de teste em "unidades" no contraprova.json (por exemplo "unidades": { "${u.caminho}": { "comandoDeTeste": "...", "ecossistema": "${u.ecossistema}" } }); ` +
        'ele roda pelo adaptador genérico, que só usa o código de saída e também nunca aprova.',
    ],
    naoVerificado: [`${u.nome}: ${u.arquivosDeCodigo} arquivo(s) de código sem nenhum teste executado, sem inventário e sem prova de eficácia (não há adaptador).`],
    escopo: { tipo: 'nenhum', descricao: `nada foi executado em ${u.nome}` },
  };
}

/**
 * Decisão por unidade e agregada. Cada unidade com código é decidida pela mesma política de "decidir"
 * (testes, prova, orçamento, sentinela), com o próprio ecossistema; a comparação com a base é global e
 * entra uma vez só. Agregação: qualquer unidade bloqueada => bloqueado; senão, qualquer unidade
 * inconclusiva (ou nenhuma unidade executada) => inconclusivo; aprovado só se todas as unidades com
 * código foram aprovadas e a comparação com a base não objetou. Unidade sem código-fonte fica de fora e é declarada.
 * @param {object} p
 * @param {Array<object>} p.unidades As unidades de execução do plano, já com "execucao" e "prova" (null se não rodaram) e "comando".
 */
export function decidirPorUnidade({ unidades, provaDesligada, comparacao, base, origemDoOrcamento, reconhecidosPeloNome = [], independentes = null, esteira = null }) {
  const rotulo = rotuloDaUnidade;
  const executadas = unidades.filter((u) => u.executar);
  const ignoradas = unidades.filter((u) => !u.executar);
  const inconclusivos = [];
  const motivos = [];
  const naoVerificado = [...SEMPRE_NAO_VERIFICADO];
  const porUnidade = [];

  for (const u of executadas) {
    const adaptador = u.semAdaptador ? GENERICO : adaptadorPorId(u.ecossistema);
    // Ecossistema só reconhecido pelo nome, com código-fonte e sem comando em "unidades": nenhum teste rodou e não há adaptador.
    const semEvidencia = u.semAdaptador && !u.comando;
    const r = semEvidencia ? decisaoSemAdaptador(u) : decidir({
      investigacao: { totais: u.totais, ecossistemas: [u.ecossistema], reconhecidosPeloNome: [] },
      ecossistemas: {
        reconhecidos: [{ id: u.ecossistema, nome: u.nome, capacidades: adaptador.capacidades, testesExecutados: true, arquivosDeCodigo: u.arquivosDeCodigo }],
        genericoUsado: Boolean(u.semAdaptador),
        reconhecidosPeloNome: [],
        monorepo: { unidades: [] },
      },
      execucao: u.execucao,
      comandoUsado: u.comando?.comando ?? null,
      provaDesligada,
      prova: u.prova,
      comparacao: null,
      base,
      origemDoOrcamento,
      ignorarComparacao: true,
    });
    porUnidade.push({ unidade: u, ...r });
    const nome = rotulo(u);
    for (const m of r.motivos) if (m !== FRASE_DE_APROVADO) motivos.push(`Unidade ${nome}: ${m}`);
    for (const n of r.naoVerificado) {
      if (SEMPRE_NAO_VERIFICADO.includes(n)) continue;
      const item = /^Ecossistema [^:]+: o adaptador não faz /.test(n) ? n : `Unidade ${nome}: ${n}`;
      if (!naoVerificado.includes(item)) naoVerificado.push(item);
    }
    if (r.decisao === 'inconclusivo') inconclusivos.push(`A unidade ${nome} ficou inconclusiva.`);
  }
  for (const u of ignoradas) {
    naoVerificado.push(`Unidade ${rotulo(u)}: ignorada, ${u.motivoSemExecucao}.`);
  }
  for (const r of reconhecidosPeloNome) {
    if (unidades.some((u) => u.semAdaptador && u.caminho === '.' && u.ecossistema === r.id)) continue; // já declarada como unidade
    naoVerificado.push(`${r.nome} (pelo arquivo ${r.marcador}): reconhecido só pelo nome, sem adaptador especializado; não foi executado.`);
  }
  if (executadas.length === 0) inconclusivos.push('Nenhuma unidade com código-fonte foi executada: não há evidência.');

  const globais = [];
  avaliarComparacao({ comparacao, base }, { inconclusivos: globais, naoVerificado });
  const motivosGlobais = [];
  const independente = avaliarIndependentes(independentes, { inconclusivos: globais, motivos: motivosGlobais, naoVerificado });
  const daEsteira = avaliarEsteira(esteira, { inconclusivos: globais, motivos: motivosGlobais, naoVerificado });
  const bloqueadas = porUnidade.filter((p) => p.decisao === 'bloqueado');
  let decisao;
  if (bloqueadas.length > 0 || independente.bloqueado || daEsteira.bloqueado) {
    decisao = 'bloqueado';
    if (bloqueadas.length > 0) motivos.unshift(`${bloqueadas.length} de ${executadas.length} unidade(s) bloqueada(s): ${bloqueadas.map((p) => rotulo(p.unidade)).join(', ')}.`);
    motivos.unshift(...motivosGlobais);
    motivos.push(...globais.map((m) => `Além disso: ${m}`));
  } else if (inconclusivos.length > 0 || globais.length > 0) {
    decisao = 'inconclusivo';
    const incs = porUnidade.filter((p) => p.decisao === 'inconclusivo');
    if (incs.length > 0) motivos.unshift(`${incs.length} de ${executadas.length} unidade(s) inconclusiva(s): ${incs.map((p) => rotulo(p.unidade)).join(', ')}.`);
    motivos.unshift(...globais);
    motivos.push(...motivosGlobais);
    if (executadas.length === 0) motivos.unshift(...inconclusivos);
  } else if (porUnidade.every((p) => p.decisao === 'aprovado')) {
    decisao = 'aprovado';
    motivos.unshift(`Todas as ${executadas.length} unidade(s) com código foram aprovadas: ${executadas.map((u) => rotulo(u)).join(', ')}.`);
    motivos.push(...motivosGlobais);
    motivos.push(FRASE_DE_APROVADO);
  } else {
    decisao = 'inconclusivo';
    motivos.unshift('Estado não previsto: por falha segura, a decisão é inconclusivo.');
  }
  if (ignoradas.length > 0) {
    motivos.push(`${ignoradas.length} unidade(s) sem código-fonte próprio foram ignoradas e declaradas no relatório: ${ignoradas.map((u) => rotulo(u)).join(', ')}.`);
  }

  const escopo = {
    tipo: 'projeto-por-unidade',
    descricao:
      `${executadas.length} unidade(s) com código, cada uma executada separadamente com o adaptador do ecossistema dela e com a própria prova de eficácia por amostra ` +
      `(defeitos simples escolhidos por regra fixa, até o limite de defeitos por unidade, não todo o código)` +
      (base ? `. Com a base "${base}", os defeitos de cada unidade caem nos arquivos alterados dela que têm pontos de mutação, quando há` : '') +
      (ignoradas.length > 0 ? `. Não cobre as unidades sem código: ${ignoradas.map((u) => rotulo(u)).join(', ')}` : ''),
    unidades: executadas.map((u) => rotulo(u)),
  };
  return { decisao, motivos, naoVerificado, escopo, porUnidade };
}

export const CODIGO_DE_SAIDA ={ aprovado: 0, bloqueado: 1, inconclusivo: 2 };
