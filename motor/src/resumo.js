// Resumo em linguagem simples, para quem não é especialista. Sai do relatório JSON já montado, só com o que foi
// observado nele: nenhum item é inventado, e cada um aponta para a seção técnica onde está a evidência.
import { suspeitasContadas } from './comparar.js';

export const TITULOS_DAS_LISTAS = [
  ['investigado', 'O que foi investigado'],
  ['executado', 'O que foi executado'],
  ['funcionou', 'O que funcionou'],
  ['naoFuncionou', 'O que não funcionou'],
  ['hipotese', 'O que é só hipótese'],
  ['naoRodou', 'O que não pôde rodar'],
];

export const TITULO_DO_RESUMO = 'Resumo em linguagem simples';

const SECAO = {
  investigacao: 'Investigação (alegações do projeto, não executadas)',
  sinais: 'Sinais a investigar (implementação incompleta ou simulada)',
  prova: 'Prova de eficácia dos testes',
  unidades: 'Unidades de execução',
  execucoes: 'Execuções registradas',
  esteira: 'Esteira de publicação',
  independentes: 'Verificações independentes',
  naoVerificado: 'O que NÃO foi verificado',
  motivos: 'Por que esta decisão',
  isolamento: 'Isolamento',
  baseDaComparacao: 'Base da comparação',
};

const LIMITE_POR_LISTA = 6;

/** Âncora que o Markdown gera para um título (minúsculas, sem pontuação, espaços viram hífen). */
export function ancoraDoTitulo(titulo) {
  return titulo
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-');
}

const plural = (n, um, varios) => (n === 1 ? um : varios);

function tituloDaComparacao(j) {
  return `Comparação com a base${j.comparacao?.base ? ` "${j.comparacao.base}"` : ''}`;
}

/** Monta as seis listas e a frase. Cada item é { texto, secao }, e "secao" é o título de uma seção do relatório técnico. */
export function montarResumoSimples(j) {
  const L = Object.fromEntries(TITULOS_DAS_LISTAS.map(([k]) => [k, []]));
  const item = (lista, texto, secao) => L[lista].push({ texto, secao });
  const inv = j.investigacao;
  const testes = (j.execucoes ?? []).filter((e) => e.tipo === 'testes');
  const unidades = j.unidades;
  const decide = Boolean(j.decisao);

  // O que foi investigado
  if (inv) item('investigado', `Li o projeto sem executar nada: ${inv.totais.arquivosDeTeste} arquivo(s) de teste, cerca de ${inv.totais.testesEstimados} teste(s) escritos.`, SECAO.investigacao);
  if (j.esteira) {
    item('investigado', j.esteira.workflows.length === 0 ? 'Procurei arquivos de publicação automática e não achei nenhum.' : `Li como texto os arquivos de publicação automática (${j.esteira.workflows.length}).`, SECAO.esteira);
  }
  if (j.comparacao?.ok) item('investigado', `Comparei o projeto com a versão de base "${j.comparacao.base}": ${j.comparacao.arquivosAlterados} arquivo(s) mudaram.`, tituloDaComparacao(j));
  if (j.independentes) {
    item('investigado', 'Conferi, sem depender dos testes do projeto, se as bibliotecas usadas estão declaradas, se os arquivos importados existem, se a documentação bate com o código e se algum teste troca o próprio código testado por um mock.', SECAO.independentes);
    if (j.independentes.criterios?.total > 0) item('investigado', `Li ${j.independentes.criterios.total} critério(s) de aceitação escritos no contraprova.json.`, SECAO.independentes);
  }

  // O que foi executado
  for (const e of testes) {
    const onde = e.unidade ? ` na parte ${e.unidade === '.' ? 'raiz' : e.unidade} (${e.ecossistema})` : '';
    item('executado', `Rodei os testes do projeto de verdade${onde}, com o comando "${e.comando}".`, SECAO.execucoes);
  }
  if (j.prova?.executada) {
    const t = j.prova.resumo?.total ?? 0;
    item('executado', `Coloquei ${t} ${plural(t, 'erro', 'erros')} de propósito no código, um de cada vez, numa cópia do projeto, e rodei os testes de novo para ver se eles percebiam.`, unidades ? SECAO.unidades : SECAO.prova);
  }
  const criterios = j.independentes?.criterios?.resultados ?? [];
  const criteriosRodados = criterios.filter((c) => c.situacao !== 'nao-rodou');
  if (criteriosRodados.length > 0) item('executado', `Rodei ${criteriosRodados.length} ${plural(criteriosRodados.length, 'critério', 'critérios')} de aceitação.`, SECAO.independentes);
  const g = j.independentes?.gerador;
  if (g && !['nao-rodou', 'sem-testes'].includes(g.situacao)) item('executado', 'Pedi testes novos a um gerador de IA e rodei os que ele devolveu.', SECAO.independentes);
  if (j.isolamento?.isolamento === true) item('executado', 'O código do projeto rodou dentro de um contêiner, sem rede.', SECAO.isolamento);

  // O que funcionou
  const passaram = testes.filter((e) => !e.tempoEsgotado && e.codigoDeSaida === 0);
  for (const e of passaram) {
    const onde = e.unidade ? ` (${e.unidade === '.' ? 'raiz' : e.unidade})` : '';
    item('funcionou', `Os testes do projeto passaram${onde}.`, SECAO.execucoes);
  }
  if (j.prova?.executada && j.prova.resumo) {
    const s = j.prova.resumo;
    if (s.detectados > 0) item('funcionou', `${s.detectados} de ${s.validos} ${plural(s.validos, 'erro colocado', 'erros colocados')} de propósito ${plural(s.detectados, 'foi percebido', 'foram percebidos')} pelos testes.`, unidades ? SECAO.unidades : SECAO.prova);
  }
  const passouCriterio = criterios.filter((c) => c.situacao === 'passou');
  if (passouCriterio.length > 0) item('funcionou', `${passouCriterio.length} ${plural(passouCriterio.length, 'critério de aceitação passou', 'critérios de aceitação passaram')}.`, SECAO.independentes);
  if (j.comparacao?.ok && suspeitasContadas(j.comparacao).length === 0) item('funcionou', 'Nenhuma mudança em testes ou configuração parece enfraquecer a verificação, em relação à base.', tituloDaComparacao(j));
  if (j.esteira && j.esteira.workflows.length > 0 && !j.esteira.achados.some((a) => ['comprovado', 'suspeito', 'inconclusivo'].includes(a.classe))) {
    item('funcionou', 'Na leitura (só de texto) da esteira de publicação, nada faz uma falha de teste parecer sucesso.', SECAO.esteira);
  }

  // O que não funcionou
  const bloqueouTestes = unidades ? unidades.filter((u) => u.decisao === 'bloqueado').length > 0 : j.decisao === 'bloqueado' && j.execucaoDosTestes && j.execucaoDosTestes.codigoDeSaida !== 0;
  if (bloqueouTestes) {
    const quais = unidades ? ` em ${unidades.filter((u) => u.decisao === 'bloqueado').map((u) => (u.caminho === '.' ? 'raiz' : u.caminho)).join(', ')}` : '';
    item('naoFuncionou', `Os testes do projeto falharam${quais}.`, SECAO.execucoes);
  }
  const mutantes = j.prova?.mutantes ?? [];
  const lacunas = mutantes.filter((m) => m.resultado === 'não detectado');
  if (lacunas.length > 0) {
    const onde = lacunas.slice(0, 3).map((m) => `${m.arquivo}:${m.linha}`).join(', ');
    item('naoFuncionou', `${lacunas.length === 1 ? 'Um erro colocado' : `${lacunas.length} erros colocados`} de propósito no código ${lacunas.length === 1 ? 'não foi percebido' : 'não foram percebidos'} pelos testes (${onde}${lacunas.length > 3 ? ', ...' : ''}).`, unidades ? SECAO.unidades : SECAO.prova);
  }
  const travados = mutantes.filter((m) => m.resultado === 'tempo esgotado');
  if (travados.length > 0) {
    item('naoFuncionou', `${travados.length} ${plural(travados.length, 'erro colocado', 'erros colocados')} de propósito ${plural(travados.length, 'fez', 'fizeram')} os testes travar até o tempo acabar; isso não conta como percebido.`, unidades ? SECAO.unidades : SECAO.prova);
  }
  for (const c of criterios.filter((x) => x.situacao === 'falhou')) item('naoFuncionou', `O critério de aceitação "${c.id}" falhou: o comportamento que ele exige não foi entregue.`, SECAO.independentes);
  for (const a of (j.esteira?.achados ?? []).filter((x) => x.classe === 'comprovado')) {
    item('naoFuncionou', `A esteira de publicação deixa falhas passarem${a.introduzido === true ? ', e foi esta alteração que fez isso' : a.introduzido === false ? ' (já era assim antes desta alteração)' : ''}: ${a.mensagem}`, SECAO.esteira);
  }

  // O que é só hipótese
  if (inv?.sinais?.total > 0) item('hipotese', `${inv.sinais.total} ${plural(inv.sinais.total, 'trecho do código parece', 'trechos do código parecem')} trabalho incompleto ou de mentira (marcadores, funções vazias, textos de exemplo). É pista para olhar, não prova.`, SECAO.sinais);
  const suspeitasDaBase = j.comparacao?.ok ? suspeitasContadas(j.comparacao).length : 0;
  if (suspeitasDaBase > 0) item('hipotese', `${suspeitasDaBase} ${plural(suspeitasDaBase, 'mudança parece', 'mudanças parecem')} enfraquecer a verificação (testes removidos ou ignorados, configuração afrouxada, esteira mexida). Pode ser legítimo: quem decide é uma pessoa.`, tituloDaComparacao(j));
  if (j.independentes?.suspeitas > 0) item('hipotese', `${j.independentes.suspeitas} ${plural(j.independentes.suspeitas, 'ponto suspeito achado', 'pontos suspeitos achados')} nas conferências independentes (por exemplo, biblioteca usada e não declarada, ou arquivo importado que não existe).`, SECAO.independentes);
  const suspeitosDaEsteira = (j.esteira?.achados ?? []).filter((a) => a.classe === 'suspeito').length;
  if (suspeitosDaEsteira > 0) item('hipotese', `${suspeitosDaEsteira} ${plural(suspeitosDaEsteira, 'ponto da esteira de publicação pode', 'pontos da esteira de publicação podem')} afrouxar a verificação, mas o motor não conseguiu provar.`, SECAO.esteira);
  if (g && ['passou', 'falhou'].includes(g.situacao)) item('hipotese', 'Os testes escritos por IA valem como hipótese: não aprovam nem bloqueiam nada.', SECAO.independentes);

  // O que não pôde rodar
  if (j.comando === 'investigar' || j.comando === 'esteira' || j.comando === 'comparar') item('naoRodou', 'Nada foi executado: este comando só lê o projeto.', SECAO.investigacao);
  if (j.comando === 'verificar' || j.comando === 'provar') {
    if (!unidades && !j.comandoDeTeste) item('naoRodou', 'Não achei como rodar os testes deste projeto.', SECAO.investigacao);
    for (const e of testes.filter((x) => x.tempoEsgotado)) item('naoRodou', `Os testes passaram do tempo limite e foram interrompidos (${e.comando}).`, SECAO.execucoes);
    if (!bloqueouTestes) {
      for (const e of testes.filter((x) => !x.tempoEsgotado && x.codigoDeSaida !== 0)) item('naoRodou', `Os testes terminaram com erro antes de provar algo (por exemplo, falta de biblioteca ou de ambiente): ${e.comando}.`, SECAO.execucoes);
    }
    if (j.prova?.desligada) item('naoRodou', 'A checagem com erros colocados de propósito foi desligada (--sem-prova): não sei se os testes pegariam um erro de verdade.', SECAO.prova);
    else if (!unidades && j.prova && !j.prova.executada && j.prova.motivoInconclusivo) item('naoRodou', `A checagem com erros colocados de propósito não pôde rodar: ${j.prova.motivoInconclusivo}`, SECAO.prova);
  }
  for (const u of unidades ?? []) {
    const nome = u.caminho === '.' ? 'raiz' : u.caminho;
    if (!u.executada) item('naoRodou', `A parte "${nome}" (${u.ecossistema.nome}) não foi executada: ${u.motivoSemExecucao}.`, SECAO.unidades);
    else if (u.prova && !u.prova.executada && u.prova.motivoInconclusivo) item('naoRodou', `A checagem com erros de propósito não rodou na parte "${nome}": ${u.prova.motivoInconclusivo}`, SECAO.unidades);
  }
  for (const c of criterios.filter((x) => x.situacao === 'nao-rodou')) item('naoRodou', `O critério de aceitação "${c.id}" não pôde rodar: ${c.motivo}.`, SECAO.independentes);
  if (g && ['nao-rodou', 'sem-testes'].includes(g.situacao)) item('naoRodou', `O gerador de testes foi pedido e não devolveu testes que pudessem rodar: ${g.motivo}.`, SECAO.independentes);
  if (j.comparacao && !j.comparacao.ok) item('naoRodou', `A comparação com a versão de base não pôde ser feita: ${j.comparacao.erro}`, tituloDaComparacao(j));
  else if (j.comando === 'verificar' && !j.comparacao) item('naoRodou', 'Sem uma versão de base, não comparei com uma versão anterior do projeto.', j.baseEscolhida ? SECAO.baseDaComparacao : SECAO.naoVerificado);
  const ilegiveis = (j.esteira?.achados ?? []).filter((a) => a.classe === 'inconclusivo').length;
  if (ilegiveis > 0) item('naoRodou', `${ilegiveis} ${plural(ilegiveis, 'trecho da esteira de publicação não pôde', 'trechos da esteira de publicação não puderam')} ser ${plural(ilegiveis, 'lido', 'lidos')}.`, SECAO.esteira);
  if (j.isolamento && j.isolamento.isolamento === false && j.isolamento.modo === 'conteiner') item('naoRodou', 'O isolamento em contêiner foi pedido e não estava disponível, então nada foi executado.', SECAO.isolamento);
  if ((j.naoVerificado ?? []).length > 0) item('naoRodou', `Há ${j.naoVerificado.length} ${plural(j.naoVerificado.length, 'ponto que o motor não verifica', 'pontos que o motor não verifica')} (segurança, desempenho, se os testes cobrem o que você quer, entre outros).`, SECAO.naoVerificado);

  const frase = decide
    ? {
        aprovado: 'Em uma frase: não achei nada contrário no que foi executado. Isso não prova que o código está sem erros.',
        bloqueado: 'Em uma frase: achei um problema comprovado (testes que falham, ou uma esteira que deixa falhas passarem). Corrija antes de seguir.',
        inconclusivo: 'Em uma frase: não há evidência suficiente para dizer que funciona. Isso não é aprovação.',
      }[j.decisao]
    : 'Em uma frase: este comando não dá veredito; só mostra o que foi lido, comparado ou executado.';
  return { frase, listas: L };
}

/** Linhas Markdown do resumo, com link para a seção técnica de cada item. */
export function resumoEmMarkdown(resumo) {
  const out = [`## ${TITULO_DO_RESUMO}`, '', resumo.frase, ''];
  for (const [chave, titulo] of TITULOS_DAS_LISTAS) {
    out.push(`**${titulo}**`, '');
    const itens = resumo.listas[chave];
    if (itens.length === 0) out.push('- Nada.');
    for (const i of itens.slice(0, LIMITE_POR_LISTA)) out.push(`- ${i.texto} ([${i.secao}](#${ancoraDoTitulo(i.secao)}))`);
    if (itens.length > LIMITE_POR_LISTA) out.push(`- E mais ${itens.length - LIMITE_POR_LISTA}: veja as seções técnicas do relatório.`);
    out.push('');
  }
  return out;
}

/** Linhas de texto do resumo, para a saída do terminal. */
export function resumoEmTexto(resumo) {
  const out = [`${TITULO_DO_RESUMO}:`, `  ${resumo.frase}`];
  for (const [chave, titulo] of TITULOS_DAS_LISTAS) {
    out.push(`  ${titulo}:`);
    const itens = resumo.listas[chave];
    if (itens.length === 0) out.push('    - Nada.');
    for (const i of itens.slice(0, LIMITE_POR_LISTA)) out.push(`    - ${i.texto} (seção "${i.secao.replace(/"/g, '')}" do relatório)`);
    if (itens.length > LIMITE_POR_LISTA) out.push(`    - E mais ${itens.length - LIMITE_POR_LISTA}: veja o relatório.`);
  }
  return out;
}
