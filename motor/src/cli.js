import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { AVISO_DE_EDICAO, ErroDeConfiguracao, NOME_DO_ARQUIVO, PADROES, lerConfiguracao, montarConfiguracao } from './configuracao.js';
import { auditarEsteira as auditarEsteiraPadrao } from './esteira.js';
import { compararComBase as compararPadrao, suspeitasContadas } from './comparar.js';
import { CODIGO_DE_SAIDA, FRASE_DE_AUTORIDADE, decidir, decidirPorUnidade } from './decidir.js';
import { criarRegistrador, executar as executarPadrao, montarAmbiente } from './executar.js';
import { ADAPTADORES, GENERICO, adaptadorPorId } from './ecossistemas/index.js';
import { MODOS_DE_ISOLAMENTO, MOTORES_DE_CONTEINER, PADRAO_DE_ISOLAMENTO, copiarParaConteiner, criarContextoDeIsolamento, execucaoBloqueadaPeloIsolamento, referenciaDeImagemValida } from './isolamento.js';
import { trechoDeFalhaDeAmbiente } from './classificar.js';
import { diretorioValido, investigar as investigarPadrao } from './investigar.js';
import { REGRAS_DE_FOCO_NA_ALTERACAO, provar as provarPadrao, resumirMutantes } from './provar.js';
import { escolherBaseAutomatica, resolverCommit } from './base.js';
import { executarVerificacoesIndependentes } from './independentes.js';
import { ARQUIVO_PADRAO_DE_ALEGACAO, alegacoesNaSaidaDoAgente, lerArquivoDeAlegacoes } from './alegacoes.js';
import { execucaoDaUnidade, executarPorUnidade, ligarComandosConfigurados, resumirUnidade } from './por-unidade.js';
import { TIPOS_DE_SINAL } from './sinais.js';
import { gravarRelatorio, montarJson } from './relatorio.js';
import { montarResumoSimples, resumoEmTexto } from './resumo.js';
import { acrescentarAoHistorico, compararComAnterior, lerHistorico, resumirExecucao } from './historico.js';
import { formatarDuracao, lerTexto, sha256 } from './util.js';
import { servirMcp } from './mcp.js';
import { MAXIMO_DE_CICLOS, NOME_DA_PASTA_DO_CICLO, PADRAO_DE_CICLOS, PADRAO_DO_TEMPO_DO_AGENTE_SEGUNDOS, aplicarAoRelatorio, avaliarParada, entradaDoAgente, instantaneoDaArvore } from './ciclo.js';
import { REF_BASE, aplicarInstrucoes, aplicarTravaClaude, descreverBaseAutomatica, efetivarAceite, gravarLinhaDeBase, lerLinhaDeBase, lerTrava, prepararAceite, registrarBaseNaTrava } from './trava.js';

const VERSAO = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;

const COMANDOS = ['iniciar', 'aceitar', 'investigar', 'verificar', 'ciclo', 'mcp', 'provar', 'esteira', 'comparar'];
const SINONIMOS = { init: 'iniciar', check: 'verificar' };
const ORIGEM_DA_SKILL = new URL('../../skills/contraprova/SKILL.md', import.meta.url);
const DESTINOS_DA_SKILL = { agentes: '.agents/skills/contraprova/SKILL.md', claude: '.claude/skills/contraprova/SKILL.md' };

export const AJUDA = `contraprova ${VERSAO} (alpha, nível consultivo local)

Uso: contraprova <comando> [diretório] [opções]

Comandos:
  iniciar      (sinônimo: init) Investiga o projeto sem executar nada, mostra um resumo e grava
               o contraprova.json com o comando de teste detectado. Não sobrescreve sem --forcar.
               Num repositório git grava também a linha de base local (refs/contraprova/base) e acrescenta
               ao AGENTS.md (e ao CLAUDE.md) as regras para agentes de IA. Veja "Trava de testes" abaixo.
  aceitar      Passo da pessoa, NÃO do agente: mostra o diff dos testes desde a linha de base, pede
               confirmação e move refs/contraprova/base para o HEAD. Exige árvore limpa e terminal
               interativo (ou --sim).
  investigar   Lê o projeto sem executar nada dele: ecossistema, comando de teste,
               inventário de testes, testes ignorados, testes sem asserção, workflows e sinais de
               implementação incompleta ou simulada (hipóteses, não mudam a decisão).
  verificar    (sinônimo: check) Investiga, executa os testes de verdade, prova que eles conseguem
               falhar, audita a esteira e (com --base) compara com uma versão anterior. Emite a decisão.
               Lê o contraprova.json, se existir; a linha de comando tem prioridade sobre o arquivo.
               Em monorepos executa cada unidade com o adaptador do ecossistema dela (veja abaixo).
  ciclo        Fluxo automatizado: roda o "verificar"; se não aprovou, chama o seu agente (--agente "<comando>") com o relatório
               (JSON por stdin e o caminho em CONTRAPROVA_RELATORIO) e verifica de novo, até aprovar ou parar. Veja "Ciclo" abaixo.
  mcp          Servidor MCP local por stdio (JSON-RPC 2.0, um projeto: a pasta informada). Ferramentas: investigar, verificar e
               relatorio. Não aceita opções. Como registrar no Claude Code e em outros clientes: motor/README.md.
  provar       Só a prova de eficácia: introduz defeitos simples numa cópia e vê se os
               testes falham. Nunca altera o projeto original. Não emite decisão.
  esteira      Lê .github/workflows como texto e classifica cada achado (comprovado, suspeito, informativo,
               legítimo ou inconclusivo). Com --base, diz se foi a alteração que o introduziu.
  comparar     Com --base <ref>, procura enfraquecimento de testes (git diff). Não emite decisão.

Opções:
  --comando "<cmd>"        Usa este comando de teste, único e na raiz, em vez do detectado. Com ele as unidades de
                           monorepo não são executadas separadamente (o relatório diz isso).
  --tempo-limite <seg>     Tempo máximo de cada execução, em segundos (padrão 600).
  --mutantes <n>           Quantidade de defeitos introduzidos na prova (padrão 10), POR unidade quando o projeto
                           é executado por unidade. Menos que o padrão reduz o critério e a decisão nunca é
                           aprovada.
  --sem-prova              Em "verificar", não faz a prova de eficácia. A decisão nunca é aprovada nesse caso
                           (inconclusivo: verificação parcial).
  --base <ref>             Referência git para a comparação. Em "verificar", os defeitos da prova caem só nas
                           linhas adicionadas ou modificadas em relação a ela. Vence qualquer escolha automática.
  --sem-historico          Em "verificar", não lê nem acrescenta ao histórico (<saída>/historico.jsonl), que guarda uma
                           linha por execução e mostra no relatório a comparação com a execução anterior. O histórico é
                           um arquivo comum, editável pelo agente: não é prova de nada e nunca muda a decisão.
  --sem-base               Em "verificar", desliga a escolha automática da base: sem comparação, e a prova usa o
                           projeto inteiro por amostra. Se --base também for passado, --base vence.
  --projeto-inteiro        Em "verificar", com base, faz também a avaliação do projeto inteiro por amostra, em
                           separado: a decisão e o código de saída continuam os da alteração.
  --gerador "<comando>"    Em "verificar", gerador opcional de testes por IA, sem fornecedor obrigatório: o comando recebe por
                           stdin um JSON com os critérios, a documentação e as assinaturas públicas (nunca o corpo das
                           funções) e grava testes na pasta contraprova_gerados/ do diretório em que roda. Os testes rodam
                           numa cópia e entram no relatório como hipótese: nunca aprovam e nunca bloqueiam, e gerador que
                           falha ou não devolve testes deixa a decisão inconclusiva. Roda pelo mesmo executor (ambiente
                           filtrado e, com --isolamento conteiner, sem rede: um gerador que chama uma API não funciona assim).
  --agente "<comando>"     Em "ciclo": o comando do seu agente (qualquer fornecedor). Roda na pasta do projeto, na sua máquina, SEM isolamento
                           e com o ambiente filtrado (declare em "ambiente" no contraprova.json, ou use --herdar-ambiente, as variáveis que
                           ele precisa, como a chave de API).
  --max-ciclos <n>         Em "ciclo": máximo de chamadas do agente (padrão 3, máximo 10). A verificação inicial não conta.
  --tempo-limite-agente <seg>  Em "ciclo": tempo máximo de cada chamada do agente (padrão 1800).
  --consultar-registro     Em "verificar", pergunta ao registro do npm ("npm view") se cada pacote importado existe. Usa a rede
                           e roda na máquina; sem esta opção o motor não usa a rede.
  --carregar-dependencias  Em "verificar", deixa o motor CARREGAR de verdade os pacotes de terceiros (import e require no Node.js,
                           import em Python) num processo filho para conferir se os nomes importados existem, quando isso não
                           dá para saber lendo os tipos e o código do pacote no disco. Isso EXECUTA código das dependências
                           instaladas; vale o ambiente filtrado e, com --isolamento conteiner, roda dentro do contêiner, sobre
                           uma cópia. Padrão desligado: sem a opção, o motor só lê arquivos e nomes de pacotes que ele não
                           consegue ler ficam como observação. No Python só há conferência com esta opção.
  --alegacao <arquivo>     Em "verificar" e "ciclo", um JSON com o que o agente diz ter feito (formato no motor/README.md:
                           testes-passam, teste-criado, arquivo-alterado, comando-funciona, sem-placeholder). Cada item é
                           conferido contra evidência do próprio motor e sai como confirmada, contrariada ou não verificável.
                           Contrariada deixa inconclusivo (ou bloqueado, se o motor executou e falhou); confirmada nunca aprova.
                           Texto livre não é interpretado. Sem a opção, o motor lê contraprova-alegacao.json na raiz, se existir.
  --herdar-ambiente        Repassa TODAS as variáveis de ambiente ao código do projeto (por padrão só uma
                           lista permitida, mais as declaradas em "ambiente" no contraprova.json).
  --isolamento <modo>      Em "verificar" e "provar": "nenhum" (padrão: o código roda na sua máquina, com as suas
                           permissões; NÃO é isolamento) ou "conteiner" (cada execução roda num contêiner Docker
                           ou Podman, sobre uma cópia temporária, sem rede, sem a pasta original e sem o seu
                           ambiente; contêiner não é máquina virtual). Também vale a chave "isolamento" do
                           contraprova.json; a linha de comando vence. O motor nunca baixa imagem e, se o
                           contêiner não está disponível, o resultado é inconclusivo: nunca roda sem isolamento.
  --motor-de-conteiner <m> "docker" ou "podman" (padrão: o primeiro que existir no PATH, nessa ordem).
  --imagem <ref>           Imagem do contêiner, já baixada (padrão: a oficial do ecossistema, fixada por digest, que
                           o motor mostra quando falta). Também vale "imagemDeConteiner" no contraprova.json.
                           Sem rede, "npm install" e "pip install" não funcionam dentro: as dependências precisam
                           estar na cópia (node_modules vai; .venv e venv não) ou numa imagem preparada por você.
  --saida <dir>            Onde gravar o relatório (padrão: <projeto>/.contraprova).
  --json                   Imprime o relatório JSON no stdout.
  --forcar                 Em "iniciar", sobrescreve o contraprova.json e a skill que já existirem.
  --com-skill              Em "iniciar", copia a skill para .agents/skills/contraprova/ no projeto
                           (padrão aberto Agent Skills: Codex, Cursor, Copilot e outros).
  --skill-claude           Em "iniciar", copia a skill para .claude/skills/contraprova/ (o Claude
                           Code não lê .agents/) e cria ou mescla .claude/settings.json com regras de
                           permissão que impedem o Claude Code de editar os testes existentes.
                           Pode ser combinada com --com-skill.
  --sem-instrucoes         Em "iniciar", não acrescenta o bloco de regras ao AGENTS.md nem mexe no CLAUDE.md.
  --sim                    Em "aceitar", confirma sem perguntar (obrigatório sem terminal interativo).
  --ajuda                  Mostra esta ajuda.
  --versao                 Mostra a versão.

Base do "verificar" (quando não há --base nem --sem-base), nesta ordem:
  1. a linha de base gravada pelo "iniciar" (refs/contraprova/base), se existir;
  2. HEAD, se a árvore de trabalho tem mudanças não commitadas (avalia só o que ainda não foi commitado);
  3. o merge-base com a branch padrão (origin/HEAD, senão main, senão master), se a branch atual não é a padrão e
     tem commits à frente dela;
  4. nenhuma: a prova usa o projeto inteiro por amostra.
  O relatório diz qual base, o commit, por que foi escolhida e como trocar. O motor nunca faz fetch nem altera o repositório.
  Com base, os defeitos caem só nas linhas alteradas (arquivos novos não rastreados valem inteiros). Se a alteração tem
  código sem nenhum ponto de mutação nas linhas alteradas, ou não tem código-fonte (só documentação, por exemplo), o
  resultado é inconclusivo: falta de medição, nunca aprovado.

Verificações independentes (comando "verificar"): imports e dependências conferidos no disco e pela toolchain (pacote
importado e não declarado, import relativo para arquivo que não existe, go build e go vet), documentação contra implementação
(README que cita script, arquivo ou link inexistente: observação, não muda a decisão), sinais de implementação simulada
cruzados com a prova e com os testes e os critérios de aceitação executáveis da chave "criterios" do contraprova.json
(critério que falha bloqueia; critério que não pôde rodar deixa inconclusivo), nomes importados que o pacote instalado não exporta
(lidos nos tipos e no código do pacote, sem executar; com --carregar-dependencias, carregando o pacote), alegações do agente (--alegacao) e auditoria de mocks nos testes (Node.js, Python e Go):
só vira suspeita o teste que substitui um módulo do próprio projeto e chama esse mesmo módulo numa asserção (mock parcial e mock de
rede, relógio, banco ou IA nunca); o resto é observação. Suspeita deixa a decisão inconclusiva.

Ciclo (comando "ciclo", só com repositório git): verificação inicial; se não aprovou, chama o agente (no máximo --max-ciclos vezes) e verifica de
novo. Para quando aprova, quando uma rodada do agente introduz enfraquecimento da verificação em relação à base (a decisão fica inconclusiva,
nunca aprovada), quando o agente não altera nada ou os mesmos motivos se repetem em duas verificações seguidas (sem progresso), quando o comando
do agente falha ou passa do tempo, e no limite. A base das rodadas depois do agente é fixada no início (commit), então um agente que comita o
enfraquecimento também é percebido. Cada verificação entra no relatório (seção "Ciclo automatizado") e no histórico. Não aceita --sem-base nem
--sem-prova. O agente não é isolado: o Contraprova só compara depois de cada rodada, não impede nada.

Decisões e códigos de saída (comando "verificar"):
  0 aprovado   1 bloqueado   2 inconclusivo   3 erro de uso
  Aprovado exige: testes passaram, prova com critério padrão, todos os defeitos válidos detectados
  (sobrevivente, tempo esgotado ou --sem-prova deixam inconclusivo) e nenhuma suspeita. Com base, a decisão e o
  código de saída são os da alteração; a avaliação do projeto inteiro (--projeto-inteiro) vai em campo separado.
  Sem --comando, um monorepo ou um projeto com vários ecossistemas executa cada unidade com código
  separadamente (suíte e prova próprias): qualquer unidade bloqueada bloqueia, qualquer inconclusiva
  deixa inconclusivo, e só aprova se todas as unidades com código forem aprovadas.
  Falha de ambiente (dependência ausente) é inconclusivo, não bloqueado.
  Esteira (workflows lidos como texto): achado comprovado (efeito escrito no arquivo, como continue-on-error no
  job de teste ou "|| true" no comando de teste) e introduzido pela alteração bloqueia; comprovado que já existia
  ou sem base para saber, suspeito e inconclusivo (âncoras de YAML, workflow de outro repositório) deixam
  inconclusivo; informativo e legítimo não mudam nada.
  O relatório e a saída de texto começam por um resumo em linguagem simples, em seis listas fixas. Cada
  "verificar" acrescenta uma linha a <saída>/historico.jsonl e o relatório compara com a execução anterior; o
  arquivo é editável pelo agente, não é prova e nunca muda a decisão (--sem-historico desliga).
  "exceção autorizada" NÃO está implementada nesta versão.
  Qualquer erro interno do motor resulta em inconclusivo (2), nunca em aprovado.
  "investigar" e "esteira" saem com 0 e não emitem decisão.

Trava de testes: a linha de base e o "verificar" que a usa dão proteção consultiva (a comparação aponta
enfraquecimento, não impede). As regras de permissão só valem para o Claude Code, e uma regra de Bash é fácil
de contornar. Nenhuma camada impede quem controla a máquina.

Limites: por padrão (--isolamento nenhum) o código do projeto roda na sua máquina com as suas permissões, sem
isolamento: tem acesso à rede, ao disco e a serviços. Filtrar o ambiente e não copiar .env reduz o risco, não o
elimina. Com --isolamento conteiner a execução vai para um contêiner sem rede e sem a pasta original, mas o kernel
continua compartilhado com a máquina: isso reduz o risco, não é garantia. O relatório diz o que cada modo protege.
Nada é enviado pela rede pelo motor. A saída dos testes é gravada localmente em .contraprova/execucoes/.
${FRASE_DE_AUTORIDADE}
`;

const OPCOES = {
  comando: { type: 'string' },
  'tempo-limite': { type: 'string' },
  mutantes: { type: 'string' },
  'sem-prova': { type: 'boolean' },
  'herdar-ambiente': { type: 'boolean' },
  isolamento: { type: 'string' },
  'motor-de-conteiner': { type: 'string' },
  imagem: { type: 'string' },
  base: { type: 'string' },
  saida: { type: 'string' },
  json: { type: 'boolean' },
  forcar: { type: 'boolean' },
  'com-skill': { type: 'boolean' },
  'skill-claude': { type: 'boolean' },
  'sem-instrucoes': { type: 'boolean' },
  'sem-base': { type: 'boolean' },
  'sem-historico': { type: 'boolean' },
  gerador: { type: 'string' },
  agente: { type: 'string' },
  'max-ciclos': { type: 'string' },
  'tempo-limite-agente': { type: 'string' },
  'consultar-registro': { type: 'boolean' },
  'carregar-dependencias': { type: 'boolean' },
  alegacao: { type: 'string' },
  'projeto-inteiro': { type: 'boolean' },
  sim: { type: 'boolean' },
  ajuda: { type: 'boolean' },
  versao: { type: 'boolean' },
};

class ErroDeUso extends Error {}

function lerNumero(texto, nome, padrao, { inteiro = false } = {}) {
  if (texto === undefined) return padrao;
  const n = Number(texto);
  if (!Number.isFinite(n) || n <= 0 || (inteiro && !Number.isInteger(n))) {
    throw new ErroDeUso(`Valor inválido para --${nome}: "${texto}".`);
  }
  return n;
}

function lerArquivoDeConfiguracao(dir) {
  try {
    return lerConfiguracao(dir);
  } catch (e) {
    if (e instanceof ErroDeConfiguracao) throw new ErroDeUso(e.message);
    throw e;
  }
}

function gravarSeguro(abs, conteudo, forcar) {
  let existia = false;
  try {
    const atual = fs.readFileSync(abs, 'utf8');
    existia = true;
    if (atual === conteudo) return { situacao: 'já estava igual' };
    if (!forcar) return { situacao: 'mantido (já existe e é diferente; use --forcar para sobrescrever)' };
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, conteudo, 'utf8');
  return { situacao: existia ? 'sobrescrito' : 'criado' };
}

/** "iniciar": investigação estática, resumo e gravação do contraprova.json (e, se pedido, da skill). */
function iniciar(v, dir, d) {
  const tempoLimiteSegundos = lerNumero(v['tempo-limite'], 'tempo-limite', PADROES.tempoLimiteSegundos);
  const mutantes = lerNumero(v.mutantes, 'mutantes', PADROES.mutantes, { inteiro: true });
  const inv = d.investigar(dir);
  // Projeto com mais de uma unidade com código: grava comandoDeTeste null, porque um comando único na raiz
  // desligaria a execução por unidade. Cada unidade usa o comando detectado dela.
  const porUnidade = !v.comando && Boolean(inv.execucaoPorUnidade?.porUnidade);
  const comando = porUnidade ? null : (v.comando ?? inv.comandoDeTeste?.comando ?? null);
  const origem = v.comando ? 'informado com --comando' : (porUnidade ? null : (inv.comandoDeTeste?.origem ?? null));
  const forcar = Boolean(v.forcar);

  // A linha de base é gravada antes de o iniciar escrever qualquer arquivo, para refletir o que a pessoa já tinha.
  const linhaDeBase = gravarLinhaDeBase(dir);

  const conteudo = `${JSON.stringify(montarConfiguracao({ comandoDeTeste: comando, tempoLimiteSegundos, mutantes }), null, 2)}\n`;
  const config = { arquivo: NOME_DO_ARQUIVO, ...gravarSeguro(path.join(dir, NOME_DO_ARQUIVO), conteudo, forcar) };
  if (config.situacao.startsWith('mantido')) {
    try {
      lerConfiguracao(dir);
      config.valido = true;
    } catch (e) {
      config.valido = false;
      config.erro = e.message;
    }
  }

  const skills = [];
  const destinos = [];
  if (v['com-skill']) destinos.push(DESTINOS_DA_SKILL.agentes);
  if (v['skill-claude']) destinos.push(DESTINOS_DA_SKILL.claude);
  if (destinos.length > 0) {
    const texto = fs.readFileSync(ORIGEM_DA_SKILL, 'utf8');
    for (const rel of destinos) skills.push({ arquivo: rel, ...gravarSeguro(path.join(dir, ...rel.split('/')), texto, forcar) });
  }

  const arquivosDeTeste = inv.inventario.map((a) => a.arquivo);
  const trava = {
    linhaDeBase,
    permissoes: v['skill-claude'] ? aplicarTravaClaude(dir, arquivosDeTeste) : null,
    instrucoes: v['sem-instrucoes'] ? null : aplicarInstrucoes(dir, forcar),
  };

  const gitignore = lerTexto(path.join(dir, '.gitignore')) ?? '';
  const ignoraSaida = /^\/?\.contraprova\/?\s*$/m.test(gitignore);
  return { inv, comando, origem, porUnidade, config, skills, trava, ignoraSaida };
}

function listaDeNomes(adaptadores) {
  const nomes = adaptadores.map((a) => a.nome);
  return nomes.length <= 1 ? nomes.join('') : `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)}`;
}

const ROTULO_DO_CRITERIO = { passou: 'PASSOU', falhou: 'FALHOU', 'nao-rodou': 'NÃO RODOU' };

function linhasDeIndependentes(ind, limite = 10) {
  const L = [`Verificações independentes: ${ind.suspeitas} suspeita(s) e ${ind.observacoes} observação(ões) (suspeita não é condenação e deixa a decisão inconclusiva; observação não muda a decisão).`];
  const curto = (t) => (t.length > 220 ? `${t.slice(0, 217)}...` : t);
  for (const a of ind.achados.filter((x) => x.nivel === 'suspeita').slice(0, limite)) L.push(`  - suspeita ${a.tipo} em ${a.arquivo}${a.linha ? `:${a.linha}` : ''}: ${curto(a.descricao)}`);
  const obs = ind.achados.filter((x) => x.nivel !== 'suspeita');
  for (const a of obs.slice(0, limite)) L.push(`  - observação ${a.tipo} em ${a.arquivo}${a.linha ? `:${a.linha}` : ''}: ${curto(a.descricao)}`);
  const total = ind.achados.length;
  const mostrados = Math.min(ind.suspeitas, limite) + Math.min(obs.length, limite);
  if (total > mostrados) L.push(`  - ... e mais ${total - mostrados}; a lista completa está no relatório.`);
  for (const c of ind.criterios.resultados) L.push(`  - critério ${c.id}: ${ROTULO_DO_CRITERIO[c.situacao]} (${c.motivo}).`);
  if (ind.criterios.total > 0) L.push(`  Os critérios estão no contraprova.json, que o agente também pode editar.`);
  if (ind.gerador) L.push(`  - testes gerados (hipótese, não evidência): ${ind.gerador.situacao}, ${ind.gerador.motivo}.`);
  if (ind.alegacoes) L.push(`  - alegações do agente (${ind.alegacoes.origem}): ${ind.alegacoes.confirmadas} confirmada(s), ${ind.alegacoes.contrariadas} contrariada(s), ${ind.alegacoes.naoVerificaveis} não verificável(is)${ind.alegacoes.erro ? `; erro: ${ind.alegacoes.erro}` : ''}. Confirmada nunca aprova.`);
  return L;
}

function linhasDaEsteira(e, limite = 12) {
  const c = e.classes ?? {};
  const resumo = ['comprovado', 'suspeito', 'inconclusivo', 'informativo', 'legitimo'].filter((k) => c[k] > 0).map((k) => `${c[k]} ${k}`).join(', ');
  const L = [`Esteira (heurística de texto): ${e.achados.length} achado(s)${resumo ? ` (${resumo})` : ''}. Só comprovado e introduzido pela alteração bloqueia; suspeito, inconclusivo e comprovado antigo deixam inconclusivo.`];
  const ordem = ['comprovado', 'suspeito', 'inconclusivo', 'informativo', 'legitimo'];
  const ordenados = [...e.achados].sort((a, b) => ordem.indexOf(a.classe) - ordem.indexOf(b.classe));
  for (const a of ordenados.slice(0, limite)) {
    const origem = a.introduzido === true ? ', introduzido pela alteração' : a.introduzido === false ? ', já existia na base' : '';
    L.push(`  - [${a.classe}${origem}] ${a.arquivo ? `${a.arquivo}${a.linha ? `:${a.linha}` : ''}: ` : ''}${a.mensagem}`);
  }
  if (e.achados.length > limite) L.push(`  - ... e mais ${e.achados.length - limite}; a lista completa está no relatório.`);
  if (e.base && !e.base.lida) L.push(`  Base: ${e.base.motivo}.`);
  L.push(`  ${e.autoridade}`);
  return L;
}

function linhasDoHistorico(h) {
  if (h.primeiraExecucao) return ['Histórico: primeira execução registrada deste projeto (arquivo comum, editável pelo agente; não é prova).'];
  const a = h.anterior;
  const L = [`Histórico (arquivo comum, editável pelo agente; não é prova): decisão ${h.decisaoMudou ? `mudou de ${a.decisao}` : `igual à anterior (${a.decisao})`}.`];
  if (h.lacunasComparaveis) L.push(`  - lacunas novas: ${h.lacunasNovas.length}; resolvidas: ${h.lacunasResolvidas.length}.`);
  if (h.cadeiaQuebrada) L.push('  - atenção: a cadeia de sha256 do histórico está quebrada (alguma linha foi alterada).');
  return L;
}

function linhasDeSinais(sinais, limite = 10) {
  if (!sinais) return [];
  const L = [`Sinais de implementação incompleta ou simulada: ${sinais.total} (hipóteses a investigar, não verificadas; não mudam a decisão).`];
  for (const s of sinais.itens.slice(0, limite)) L.push(`  - ${s.arquivo}:${s.linha} (${TIPOS_DE_SINAL[s.tipo]}): ${s.trecho}`);
  if (sinais.total > limite) L.push(`  - ... e mais ${sinais.total - limite}; a lista completa (até ${sinais.itens.length}) está no relatório.`);
  return L;
}

function linhasDeTrava(t) {
  const L = [];
  const b = t.linhaDeBase;
  if (b.situacao === 'gravada') L.push(`Linha de base: ${REF_BASE} gravada no commit ${b.commit.slice(0, 12)} (local: não cria commit, não faz push e não usa tag). O "verificar" a usa sozinho; "--base <ref>" vence e "--sem-base" desliga.`);
  else if (b.situacao === 'ja-existia') L.push(`Linha de base: ${REF_BASE} já existia (commit ${b.commit.slice(0, 12)}) e não foi movida. Só o comando "aceitar", passo da pessoa, a move.`);
  else L.push(`Aviso: a linha de base NÃO foi gravada: ${b.motivo}.`);
  const p = t.permissoes;
  if (p) {
    if (p.situacao === 'nao-alterado') L.push(`Aviso: ${p.arquivo} não foi alterado: ${p.motivo}.`);
    else L.push(`Trava no Claude Code: ${p.arquivo} ${p.situacao} (${p.regras} regras de deny, ${p.arquivosTravados} arquivo(s) de teste existente(s); ${p.adicionadas} adicionada(s), ${p.removidas} removida(s)). Testes novos em arquivos novos continuam permitidos. Regra de Bash é fácil de contornar e as outras ferramentas não têm regra equivalente: para elas vale a linha de base com o "verificar".`);
  } else {
    L.push('Trava no Claude Code: não instalada (use --skill-claude para criar as regras de permissão em .claude/settings.json).');
  }
  const i = t.instrucoes;
  if (i) {
    L.push(`Instruções para agentes: ${i.agentes.arquivo} ${i.agentes.situacao}${i.agentes.situacao === 'mantido' ? ' (o bloco existente é diferente; use --forcar para atualizá-lo)' : ''}; ${i.claude.arquivo} ${i.claude.situacao}.`);
  } else {
    L.push('Instruções para agentes: não acrescentadas (--sem-instrucoes).');
  }
  return L;
}

function linhasDeIniciar(r, dir) {
  const { inv } = r;
  const L = [];
  L.push('Contraprova: investigação inicial (nada do projeto foi executado).', '');
  L.push(`Ecossistema: ${inv.ecossistemas.length ? inv.ecossistemas.join(', ') : 'não reconhecido'}.`);
  if (r.porUnidade) {
    L.push('Comando de teste: um por unidade (o "verificar" executa cada unidade com código separadamente, sem comando único na raiz).');
    for (const u of inv.execucaoPorUnidade.unidades) {
      const nome = u.caminho === '.' ? 'raiz' : u.caminho;
      L.push(
        u.executar
          ? `  - ${nome} (${u.nome}): ${u.comandoDeTeste ? `${u.comandoDeTeste.comando} (origem: ${u.comandoDeTeste.origem})` : 'nenhum comando detectado: a unidade ficará inconclusiva até você informar um em "unidades" do contraprova.json'}.`
          : `  - ${nome} (${u.nome}): sem código-fonte próprio, será ignorada e declarada no relatório.`,
      );
    }
  } else {
    L.push(r.comando ? `Comando de teste: ${r.comando} (origem: ${r.origem}).` : 'Comando de teste: nenhum detectado.');
  }
  L.push(`Arquivos de teste: ${inv.totais.arquivosDeTeste}, com cerca de ${inv.totais.testesEstimados} teste(s).`);
  L.push(`Testes ignorados (skip, only, todo): ${inv.totais.testesIgnorados}.`);
  L.push(`Arquivos de teste sem asserção reconhecível: ${inv.totais.arquivosSemAssercao}.`);
  for (const a of inv.inventario.filter((x) => x.semAssercao)) L.push(`  - ${a.arquivo}`);
  L.push(`Workflows em .github/workflows: ${inv.workflows.length}.`);
  L.push(...linhasDeSinais(inv.sinais));
  const naoReconhecido = [];
  if (inv.ecossistemas.length === 0) naoReconhecido.push(`ecossistema (só ${listaDeNomes(ADAPTADORES)} são reconhecidos; outros precisam de --comando)`);
  for (const r of inv.reconhecidosPeloNome ?? []) {
    naoReconhecido.push(`${r.nome} (pelo arquivo ${r.marcador}): reconhecido pelo nome, sem adaptador especializado: só execução genérica, com --comando`);
  }
  naoReconhecido.push(...inv.observacoes);
  if (naoReconhecido.length > 0) {
    L.push('O que não foi reconhecido:');
    for (const o of naoReconhecido) L.push(`  - ${o}`);
  }
  L.push('');
  if (r.porUnidade) {
    L.push(`${NOME_DO_ARQUIVO} foi gravado com "comandoDeTeste": null de propósito: um comando único na raiz desligaria a execução por unidade.`);
  } else if (!r.comando) {
    L.push(`Aviso: nenhum comando de teste foi detectado. ${NOME_DO_ARQUIVO} foi gravado com "comandoDeTeste": null. Informe o seu: contraprova iniciar --comando "<cmd>" --forcar (ou edite o arquivo).`);
  }
  L.push(`${r.config.arquivo}: ${r.config.situacao}.`);
  if (r.config.valido === false) L.push(`Aviso: o ${NOME_DO_ARQUIVO} existente é inválido e o "verificar" vai recusá-lo: ${r.config.erro}`);
  for (const s of r.skills) L.push(`Skill ${s.arquivo}: ${s.situacao}.`);
  L.push(...linhasDeTrava(r.trava));
  L.push('', 'Próximo passo: rode "contraprova verificar" (ou "contraprova check") nesta pasta.');
  L.push(`Recomendações: versione o ${NOME_DO_ARQUIVO} junto com o projeto${r.ignoraSaida ? '' : ' e coloque .contraprova/ no .gitignore (os relatórios e a saída dos testes ficam lá)'}. Eu não altero o seu .gitignore.`);
  L.push(AVISO_DE_EDICAO, FRASE_DE_AUTORIDADE);
  return L;
}

/**
 * Ajuste do comando na hora de executar, pelos adaptadores (por exemplo, o executável certo do Python).
 * Devolve o comando final e, se mudou algo, a nota para o relatório.
 */
function ajustarComando(comando, dir) {
  let atual = comando;
  const notas = [];
  for (const a of ADAPTADORES) {
    if (!a.ajustarComando) continue;
    const r = a.ajustarComando(atual, dir);
    if (r.comando !== atual && r.origem) notas.push(r.origem);
    atual = r.comando;
  }
  return { comando: atual, nota: notas.length > 0 ? notas.join('; ') : null };
}

/** Primeiro número de testes que algum dos adaptadores sabe ler da saída. */
function contarTestes(adaptadores, saida) {
  for (const a of adaptadores) {
    const n = a.contarTestesExecutados(saida);
    if (n !== null) return n;
  }
  return null;
}

/**
 * O executor único do motor para tudo que roda comando do projeto ou do usuário (testes, critérios, gerador, toolchain):
 * mesmo ambiente filtrado, mesmo tempo limite e, com --isolamento conteiner, sempre dentro do contêiner e sobre uma cópia.
 * "raiz" é uma cópia que já existe (a execução roda dentro dela); sem "raiz", com contêiner, o motor faz a cópia.
 * @returns {Promise<{ r?: object, bloqueio?: string, noConteiner: boolean }>} bloqueio: o isolamento pedido não estava disponível e nada foi executado.
 */
async function rodarComando(d, ctx, comando, tempoLimiteMs, adaptador, { cwd = ctx.dir, rotulo = null, raiz = null, entrada } = {}) {
  const extra = entrada !== undefined ? { entrada } : {};
  if (!ctx.isolamento?.ativo) return { r: await d.executar(comando, { cwd, tempoLimiteMs, ambiente: ctx.ambiente, ...extra }), noConteiner: false };
  const iso = ctx.isolamento.resolver(adaptador ?? GENERICO, rotulo);
  if (!iso.ok) return { bloqueio: iso.motivo, noConteiner: true };
  // A pasta original nunca é montada no contêiner: a execução vai para uma cópia.
  const copia = raiz ? null : ctx.isolamento.copiar(ctx.dir);
  try {
    const r = await d.executar(comando, {
      cwd: raiz ? cwd : path.join(copia.raiz, path.relative(ctx.dir, cwd)),
      tempoLimiteMs,
      ambiente: ctx.ambiente,
      isolamento: { motor: iso.motor, imagemId: iso.imagemId, raiz: raiz ?? copia.raiz },
      ...extra,
    });
    return { r, noConteiner: true };
  } finally {
    copia?.remover();
  }
}

async function executarTestes(d, ctx, comando, tempoLimiteMs, adaptadoresDoComando, { cwd = ctx.dir, extra = {} } = {}) {
  const noConteiner = Boolean(ctx.isolamento?.ativo);
  const adaptador = adaptadoresDoComando[0] ?? GENERICO;
  const exec = await rodarComando(d, ctx, comando, tempoLimiteMs, adaptador, { cwd, rotulo: extra.unidade ? `unidade ${extra.unidade === '.' ? 'raiz' : extra.unidade}` : null });
  if (exec.bloqueio) return execucaoBloqueadaPeloIsolamento(comando, exec.bloqueio);
  const r = exec.r;
  const registro = ctx.registrador.registrar('testes', r, extra);
  const ferramentaAusente = ADAPTADORES.map((a) => a.ferramentaAusente?.(r.saida, comando) ?? null).find(Boolean) ?? null;
  return {
    id: registro.id,
    comando,
    codigo: r.codigo,
    codigoDeSaida: r.codigo,
    tempoEsgotado: r.tempoEsgotado,
    naoExecutavel: r.naoExecutavel,
    erroDeExecucao: r.erroDeExecucao,
    noConteiner,
    testesExecutados: contarTestes(adaptadoresDoComando, r.saida),
    ferramentaAusente,
    falhaDeAmbiente:
      r.codigo !== 0 && !r.tempoEsgotado && !r.naoExecutavel && !r.erroDeExecucao && !ferramentaAusente
        ? trechoDeFalhaDeAmbiente(r.saida, ADAPTADORES)
        : null,
  };
}

/**
 * Quais ecossistemas o comando de teste usado cobre. Com o comando detectado, é o ecossistema dele.
 * Com um comando que a pessoa informou (--comando ou contraprova.json) não há como saber qual
 * ecossistema ele testa: vale o primeiro reconhecido, na ordem fixa dos adaptadores, e os demais
 * entram no relatório como não executados. Sem nenhum reconhecido, vale o adaptador genérico (lista vazia).
 */
function adaptadoresExecutados(inv, informado, doArquivo) {
  if (!inv) return [];
  const reconhecidos = inv.ecossistemas.map(adaptadorPorId);
  if (informado || doArquivo.comandoDeTeste) return reconhecidos.slice(0, 1);
  return inv.ecossistemaDoComando ? [adaptadorPorId(inv.ecossistemaDoComando)] : [];
}

/** O que o relatório diz sobre os ecossistemas do projeto e o que foi executado em cada um. */
function descreverEcossistemas(inv, executados, comandoUsado, motivoDoComandoUnico) {
  const idsExecutados = new Set(executados.map((a) => a.id));
  const reconhecidos = inv.detalhesPorEcossistema.map((e) => ({ ...e, testesExecutados: idsExecutados.has(e.id) }));
  const monorepo = inv.monorepo ?? { marcadoresNaRaiz: [], unidades: [] };
  return {
    modo: 'comando-unico',
    motivoDoComandoUnico,
    reconhecidos,
    executados: [...idsExecutados],
    naoExecutados: reconhecidos.filter((e) => !e.testesExecutados).map((e) => e.id),
    genericoUsado: Boolean(comandoUsado) && executados.length === 0,
    reconhecidosPeloNome: inv.reconhecidosPeloNome ?? [],
    monorepo: { ...monorepo, unidades: monorepo.unidades.map((u) => ({ ...u, execucao: execucaoDaUnidade(u, [], 'comando-unico') })) },
  };
}

/** Os ecossistemas no modo por unidade: o que importa de cada um está na lista de unidades, não aqui. */
function descreverEcossistemasPorUnidade(inv, resultados) {
  const monorepo = inv.monorepo ?? { marcadoresNaRaiz: [], unidades: [] };
  return {
    modo: 'por-unidade',
    reconhecidos: [],
    executados: [...new Set(resultados.filter((r) => r.executar && (r.execucao || r.prova)).map((r) => r.ecossistema))],
    naoExecutados: [],
    genericoUsado: false,
    reconhecidosPeloNome: inv.reconhecidosPeloNome ?? [],
    monorepo: { ...monorepo, unidades: monorepo.unidades.map((u) => ({ ...u, execucao: execucaoDaUnidade(u, resultados, 'por-unidade') })) },
  };
}

/** Por que a prova de eficácia não pode rodar quando nenhum adaptador do comando sabe mutar. */
function motivoSemProva(executados, execucao) {
  const resultado = execucao ? `os testes rodaram (código de saída ${execucao.codigo})` : 'o comando de teste existe';
  if (executados.length === 0) {
    return `não há adaptador para este ecossistema: ${resultado}, mas a eficácia deles não pode ser medida, porque o motor não tem operadores de mutação validados para esta linguagem. Isso é falta de medição, não falta de qualidade.`;
  }
  return `o adaptador de ${executados.map((a) => a.nome).join(', ')} não tem operadores de mutação: ${resultado}, mas a eficácia deles não pode ser medida. Isso é falta de medição, não falta de qualidade.`;
}

/** As funções com que as verificações independentes executam coisas: todas passam pelo executor único (rodarComando). */
function criarExecutoresIndependentes(d, ctx, tempoLimiteMs, adaptadorDoProjeto) {
  const rodar = async (comando, { tipo, adaptador = null, cwd = ctx.dir, rotulo = null, extra = {} }) => {
    const final = ctx.isolamento?.ativo ? comando : ajustarComando(comando, cwd).comando;
    const exec = await rodarComando(d, ctx, final, tempoLimiteMs, adaptador ?? adaptadorDoProjeto, { cwd, rotulo });
    const registro = exec.r ? ctx.registrador.registrar(tipo, exec.r, extra) : null;
    return { r: exec.r ?? null, bloqueio: exec.bloqueio ?? null, registro };
  };
  const rodarGerador = async (comando, { cwd, entrada }) => {
    const exec = await rodarComando(d, ctx, comando, tempoLimiteMs, adaptadorDoProjeto, { cwd, raiz: cwd, rotulo: 'gerador de testes', entrada });
    const registro = exec.r ? ctx.registrador.registrar('gerador', exec.r) : null;
    return { r: exec.r ?? null, bloqueio: exec.bloqueio ?? null, registro };
  };
  const rodarNaCopia = async (comando, { cwd, raiz, tipo = 'teste-gerado', rotulo = 'testes gerados' }) => {
    const final = ctx.isolamento?.ativo ? comando : ajustarComando(comando, cwd).comando;
    const exec = await rodarComando(d, ctx, final, tempoLimiteMs, adaptadorDoProjeto, { cwd, raiz, rotulo });
    const registro = exec.r ? ctx.registrador.registrar(tipo, exec.r) : null;
    return { r: exec.r ?? null, bloqueio: exec.bloqueio ?? null, registro };
  };
  // A consulta ao registro usa a rede: roda na máquina mesmo com contêiner (não executa código do projeto).
  const rodarNoHost = async (comando, { tipo }) => {
    const r = await d.executar(comando, { cwd: ctx.dir, tempoLimiteMs: Math.min(tempoLimiteMs, 60000), ambiente: ctx.ambiente });
    const registro = ctx.registrador.registrar(tipo, r, { consulta: comando });
    return { ...r, registro: registro.id };
  };
  const criarCopia = () => {
    if (ctx.isolamento?.ativo) return ctx.isolamento.copiar(ctx.dir);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'contraprova-gerados-'));
    const raiz = path.join(tmp, 'projeto');
    try {
      copiarParaConteiner(ctx.dir, raiz);
    } catch (e) {
      fs.rmSync(tmp, { recursive: true, force: true });
      throw e;
    }
    return { raiz, remover: () => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) };
  };
  return { rodar, rodarGerador, rodarNaCopia, rodarNoHost, criarCopia };
}

async function verificacoesIndependentes(d, ctx, { inv, base, mutantes, criterios, gerador, consultarRegistro, carregarDependencias = false, alegacoes = null, testes = null, tempoLimiteMs, progresso }) {
  const adaptadorDoProjeto = (inv.ecossistemaDoComando ? adaptadorPorId(inv.ecossistemaDoComando) : inv.ecossistemas[0] ? adaptadorPorId(inv.ecossistemas[0]) : null) ?? GENERICO;
  return executarVerificacoesIndependentes({
    dir: ctx.dir,
    investigacao: inv,
    comparacao: ctx.comparacao,
    base,
    mutantes,
    criterios,
    gerador,
    consultarRegistro,
    carregarDependencias,
    alegacoes,
    testes,
    progresso,
    noConteiner: Boolean(ctx.isolamento?.ativo),
    ...criarExecutoresIndependentes(d, ctx, tempoLimiteMs, adaptadorDoProjeto),
  });
}

/**
 * O que o motor mediu sobre os testes, para conferir a alegação "testes-passam": só o que ele executou de fato.
 * Qualquer coisa que não seja um resultado conclusivo (tempo limite, ferramenta ausente, zero testes) é "nao-verificavel".
 */
function resumoDosTestes(execucao) {
  if (!execucao) return { situacao: 'nao-verificavel', detalhe: 'os testes não foram executados (sem comando de teste)' };
  if (execucao.bloqueioDeIsolamento) return { situacao: 'nao-verificavel', detalhe: 'o isolamento pedido não estava disponível' };
  if (execucao.tempoEsgotado) return { situacao: 'nao-verificavel', detalhe: 'o tempo limite dos testes estourou' };
  if (execucao.naoExecutavel || execucao.erroDeExecucao) return { situacao: 'nao-verificavel', detalhe: 'o comando de teste não pôde ser executado' };
  if (execucao.codigo === 0) {
    if (execucao.testesExecutados === 0) return { situacao: 'nao-verificavel', detalhe: 'o comando terminou com sucesso mas informou zero testes executados' };
    return { situacao: 'passou', detalhe: `código de saída 0, ${execucao.testesExecutados ?? 'número de testes não informado'} teste(s), execução ${execucao.id ?? '?'}` };
  }
  if (execucao.ferramentaAusente || execucao.falhaDeAmbiente) return { situacao: 'nao-verificavel', detalhe: 'a execução falhou por ambiente (ferramenta ou dependência ausente), não por comportamento' };
  return { situacao: 'falhou', detalhe: `código de saída ${execucao.codigo}, execução ${execucao.id ?? '?'}` };
}

function resumoDosTestesPorUnidade(resultados) {
  const executadas = resultados.filter((u) => u.executar);
  const resumos = executadas.map((u) => ({ u, r: resumoDosTestes(u.execucao) }));
  const falhou = resumos.find((x) => x.r.situacao === 'falhou');
  if (falhou) return { situacao: 'falhou', detalhe: `unidade ${falhou.u.caminho}: ${falhou.r.detalhe}` };
  if (resumos.length > 0 && resumos.every((x) => x.r.situacao === 'passou')) return { situacao: 'passou', detalhe: `todas as ${resumos.length} unidade(s) com código passaram` };
  const pendente = resumos.find((x) => x.r.situacao !== 'passou');
  return { situacao: 'nao-verificavel', detalhe: pendente ? `unidade ${pendente.u.caminho}: ${pendente.r.detalhe}` : 'nenhuma unidade com código foi executada' };
}

/**
 * De onde vêm as alegações desta verificação: --alegacao (vence), a saída do agente do ciclo ou o arquivo padrão na raiz.
 * Devolve null se não há nenhuma.
 */
function prepararAlegacoes(v, dir, doAgente) {
  if (v.alegacao !== undefined) {
    const r = lerArquivoDeAlegacoes(path.resolve(v.alegacao));
    if (!r.existe) throw new ErroDeUso(`O arquivo de alegações "${v.alegacao}" não existe.`);
    return { origem: 'passado com --alegacao', arquivo: v.alegacao, ...r };
  }
  if (doAgente) return { origem: 'saída do agente (última linha JSON com "alegacoes")', arquivo: null, ...doAgente };
  const r = lerArquivoDeAlegacoes(path.join(dir, ARQUIVO_PADRAO_DE_ALEGACAO));
  if (!r.existe) return null;
  return { origem: `arquivo padrão ${ARQUIVO_PADRAO_DE_ALEGACAO} na raiz do projeto`, arquivo: ARQUIVO_PADRAO_DE_ALEGACAO, ...r };
}

function anexarSuspeitasDaBase(ctx) {
  if (!ctx.linhaDeBase || !ctx.comparacao?.ok) return;
  for (const s of ctx.linhaDeBase.suspeitas) ctx.comparacao.suspeitas.push({ arquivo: ctx.linhaDeBase.ref, ...s });
}

const ROTULO_DO_PROJETO_INTEIRO = 'Avaliação do projeto inteiro, por amostra. É separada da decisão da alteração: não muda a decisão principal nem o código de saída.';

/** Por que a avaliação do projeto inteiro (--projeto-inteiro) não se aplica, ou null se ela pode rodar. */
function motivoSemProjetoInteiro(base, focoNaAlteracao, provaDesligada) {
  if (!base) return 'A opção --projeto-inteiro não teve efeito: sem base, a decisão já é a do projeto inteiro por amostra.';
  if (!focoNaAlteracao) return 'A opção --projeto-inteiro não teve efeito: a decisão principal já é a do projeto inteiro por amostra (a prova não ficou focada na alteração).';
  if (provaDesligada) return 'A opção --projeto-inteiro não teve efeito: a prova de eficácia está desligada (--sem-prova).';
  return null;
}

/** Imagem e motor do isolamento para a prova, ou o motivo de ela não poder rodar com o isolamento pedido. */
function opcoesDeIsolamentoDaProva(ctx, adaptador) {
  if (!ctx.isolamento?.ativo) return {};
  const iso = ctx.isolamento.resolver(adaptador);
  if (!iso.ok) return { bloqueio: iso.motivo };
  return { isolamento: { motor: iso.motor, imagemId: iso.imagemId }, aoCopiar: (info) => ctx.isolamento.registrarCopia(info) };
}

async function rodar(comando, v, dir, saida, d, io, extra = {}) {
  const executa = comando === 'verificar' || comando === 'provar';
  let arquivoDeConfig = { existe: false };
  if (executa) arquivoDeConfig = lerArquivoDeConfiguracao(dir);
  const doArquivo = arquivoDeConfig.existe ? arquivoDeConfig.dados : {};
  const tempoLimiteSegundos = v['tempo-limite'] !== undefined ? lerNumero(v['tempo-limite'], 'tempo-limite', PADROES.tempoLimiteSegundos) : (doArquivo.tempoLimiteSegundos ?? PADROES.tempoLimiteSegundos);
  const tempoLimiteMs = tempoLimiteSegundos * 1000;
  const limite = v.mutantes !== undefined ? lerNumero(v.mutantes, 'mutantes', PADROES.mutantes, { inteiro: true }) : (doArquivo.mutantes ?? PADROES.mutantes);
  const provaDesligada = Boolean(v['sem-prova']);
  if (v['projeto-inteiro'] && comando !== 'verificar') throw new ErroDeUso('A opção --projeto-inteiro só vale no comando "verificar".');
  for (const nome of ['gerador', 'consultar-registro', 'carregar-dependencias', 'alegacao']) {
    if (v[nome] !== undefined && comando !== 'verificar') throw new ErroDeUso(`A opção --${nome} só vale no comando "verificar".`);
  }
  if (v.alegacao !== undefined && v.alegacao.trim() === '') throw new ErroDeUso('A opção --alegacao precisa do caminho de um arquivo JSON.');
  if (v.gerador !== undefined && v.gerador.trim() === '') throw new ErroDeUso('A opção --gerador precisa de um comando entre aspas, por exemplo --gerador "node meu-gerador.js".');
  const criterios = comando === 'verificar' ? (doArquivo.criterios ?? []) : [];
  let base = v.base;
  let linhaDeBase = null;
  let baseEscolhida = null;
  if (comando === 'verificar') {
    // Ordem: --base explícito, linha de base gravada pelo iniciar, árvore com mudanças (HEAD), merge-base com a branch padrão, nenhuma.
    // A mesma base serve à comparação de enfraquecimento e ao foco dos defeitos nas linhas alteradas.
    if (base) {
      const commit = resolverCommit(dir, base);
      baseEscolhida = {
        ref: base,
        commit,
        regra: 'explicita',
        explicacao: `${base}${commit ? ` (commit ${commit.slice(0, 12)})` : ''}. Foi usada porque foi passada com --base. Para não usar nenhuma, passe --sem-base`,
      };
    } else if (v['sem-base']) {
      baseEscolhida = {
        ref: null,
        commit: null,
        regra: 'desligada',
        explicacao: 'Nenhuma base: --sem-base desligou a escolha automática. A prova usa o projeto inteiro por amostra, e nenhuma comparação com uma versão anterior foi feita. Para escolher uma, passe --base <ref>',
      };
    } else {
      linhaDeBase = lerLinhaDeBase(dir);
      if (linhaDeBase) {
        base = linhaDeBase.ref;
        baseEscolhida = { ref: linhaDeBase.ref, commit: linhaDeBase.commit, regra: 'linha-de-base', explicacao: descreverBaseAutomatica(linhaDeBase) };
      } else {
        baseEscolhida = escolherBaseAutomatica(dir);
        base = baseEscolhida.ref;
      }
    }
  }
  const ambiente = { herdar: Boolean(v['herdar-ambiente']), extras: doArquivo.ambiente ?? [] };
  if (comando === 'comparar' && !base) throw new ErroDeUso('O comando "comparar" exige --base <ref>.');

  // Isolamento: a linha de comando vence o arquivo; o padrão é "nenhum". Opções do contêiner sem o modo "conteiner" são erro, não são ignoradas.
  for (const nome of ['isolamento', 'motor-de-conteiner', 'imagem']) {
    if (v[nome] !== undefined && !executa) throw new ErroDeUso(`A opção --${nome} só vale nos comandos "verificar" e "provar".`);
  }
  if (v.isolamento !== undefined && !MODOS_DE_ISOLAMENTO.includes(v.isolamento)) {
    throw new ErroDeUso(`Valor inválido para --isolamento: "${v.isolamento}" (os modos são: ${MODOS_DE_ISOLAMENTO.join(', ')}).`);
  }
  if (v['motor-de-conteiner'] !== undefined && !MOTORES_DE_CONTEINER.includes(v['motor-de-conteiner'])) {
    throw new ErroDeUso(`Valor inválido para --motor-de-conteiner: "${v['motor-de-conteiner']}" (use ${MOTORES_DE_CONTEINER.join(' ou ')}).`);
  }
  if (v.imagem !== undefined && !referenciaDeImagemValida(v.imagem)) {
    throw new ErroDeUso(`Valor inválido para --imagem: "${v.imagem}" (use o nome de uma imagem já baixada, sem espaços e sem começar por "-").`);
  }
  const modoDeIsolamento = v.isolamento ?? doArquivo.isolamento ?? PADRAO_DE_ISOLAMENTO;
  if (modoDeIsolamento !== 'conteiner' && (v['motor-de-conteiner'] !== undefined || v.imagem !== undefined)) {
    throw new ErroDeUso('--motor-de-conteiner e --imagem só valem com --isolamento conteiner (ou "isolamento": "conteiner" no contraprova.json).');
  }
  const imagemInformada = v.imagem ?? doArquivo.imagemDeConteiner ?? null;

  const origemDe = (cli, arquivo) => (cli !== undefined ? 'linha de comando' : arquivo !== undefined ? NOME_DO_ARQUIVO : 'padrão do motor');
  const ctx = {
    comando,
    dir,
    nomeDoProjeto: path.basename(dir),
    versaoDoMotor: VERSAO,
    linhaDeBase: linhaDeBase ? { ...linhaDeBase, explicacao: descreverBaseAutomatica(linhaDeBase) } : null,
    baseEscolhida,
    opcoes: {
      comandoInformado: v.comando ?? null,
      tempoLimiteSegundos: tempoLimiteMs / 1000,
      mutantes: limite,
      semProva: provaDesligada,
      base: base ?? null,
      semBase: Boolean(v['sem-base']),
      projetoInteiro: Boolean(v['projeto-inteiro']),
      gerador: v.gerador ?? null,
      consultarRegistro: Boolean(v['consultar-registro']),
      carregarDependencias: Boolean(v['carregar-dependencias']),
      alegacao: v.alegacao ?? null,
      herdarAmbiente: ambiente.herdar,
      ...(executa ? { isolamento: modoDeIsolamento, motorDeConteiner: v['motor-de-conteiner'] ?? null, imagem: imagemInformada } : {}),
    },
    ambiente,
    registros: [],
    provaDesligada,
    avisos: [],
  };
  if (executa) {
    ctx.configuracao = {
      arquivo: arquivoDeConfig.existe ? NOME_DO_ARQUIVO : null,
      sha256: arquivoDeConfig.existe ? arquivoDeConfig.sha256 : null,
      valores: {
        tempoLimiteSegundos: { valor: tempoLimiteSegundos, origem: origemDe(v['tempo-limite'], doArquivo.tempoLimiteSegundos) },
        mutantes: { valor: limite, origem: origemDe(v.mutantes, doArquivo.mutantes) },
        comandoDeTeste: { valor: null, origem: 'nenhum' },
        isolamento: { valor: modoDeIsolamento, origem: origemDe(v.isolamento, doArquivo.isolamento) },
        ...(imagemInformada ? { imagemDeConteiner: { valor: imagemInformada, origem: origemDe(v.imagem, doArquivo.imagemDeConteiner) } } : {}),
        ambiente: { valor: doArquivo.ambiente ?? [], origem: doArquivo.ambiente ? NOME_DO_ARQUIVO : 'padrão do motor' },
        ...(doArquivo.criterios ? { criterios: { valor: doArquivo.criterios.map((c) => c.id), origem: NOME_DO_ARQUIVO } } : {}),
      },
      aviso: arquivoDeConfig.existe ? AVISO_DE_EDICAO : null,
    };
  }
  if (executa) {
    ctx.ambienteDoFilho = montarAmbiente(ambiente).descricao;
    ctx.registrador = criarRegistrador(saida);
    ctx.registros = ctx.registrador.registros;
    ctx.isolamento = (d.criarIsolamento ?? criarContextoDeIsolamento)({
      modo: modoDeIsolamento,
      motorPreferido: v['motor-de-conteiner'] ?? null,
      imagemInformada,
      origemDoModo: origemDe(v.isolamento, doArquivo.isolamento),
      herdarAmbiente: ambiente.herdar,
    });
  }
  const progresso = io.stderr.isTTY && !v.json ? (t) => io.stderr.write(`${t}\n`) : undefined;
  // O ajuste do comando (por exemplo, o Python do ambiente virtual) usa caminhos da máquina: dentro do contêiner não valem.
  const ajustar = (c, pasta) => (ctx.isolamento?.ativo ? { comando: c, nota: null } : ajustarComando(c, pasta));

  let codigo = 0;

  if (comando !== 'comparar') ctx.investigacao = d.investigar(dir);
  const inv = ctx.investigacao;

  if (inv) {
    const detectado = inv.comandoDeTeste;
    const informado = v.comando;
    if (informado) {
      ctx.comandoUsado = informado;
      ctx.origemDoComando = 'informado com --comando';
    } else if (doArquivo.comandoDeTeste) {
      ctx.comandoUsado = doArquivo.comandoDeTeste;
      ctx.origemDoComando = `${NOME_DO_ARQUIVO} (comandoDeTeste)`;
    } else if (detectado) {
      ctx.comandoUsado = detectado.comando;
      ctx.origemDoComando = detectado.origem;
    }
    if (ctx.configuracao && ctx.comandoUsado) {
      ctx.configuracao.valores.comandoDeTeste = {
        valor: ctx.comandoUsado,
        origem: informado ? 'linha de comando' : doArquivo.comandoDeTeste ? NOME_DO_ARQUIVO : 'detectado pela investigação',
      };
    }
  }

  // Execução por unidade: sem comando único (--comando ou comandoDeTeste no contraprova.json), um projeto com
  // unidades de monorepo ou com mais de um ecossistema com código na raiz executa cada unidade separadamente.
  const comandoUnico = v.comando ? 'comando único informado com --comando' : doArquivo.comandoDeTeste ? `comando único do comandoDeTeste no ${NOME_DO_ARQUIVO}` : null;
  const plano = inv?.execucaoPorUnidade;
  const unidadesDoArquivo = doArquivo.unidades ?? null;
  const porUnidade = Boolean(executa && plano && !comandoUnico && (plano.porUnidade || unidadesDoArquivo));
  let configuradas = new Map();
  if (executa && plano && unidadesDoArquivo) {
    if (comandoUnico) {
      ctx.avisos.push(`"unidades" do ${NOME_DO_ARQUIVO} não foi usado: ${comandoUnico}, então as unidades não foram executadas separadamente.`);
    } else {
      try {
        configuradas = ligarComandosConfigurados(plano, unidadesDoArquivo);
      } catch (e) {
        if (e instanceof ErroDeConfiguracao) throw new ErroDeUso(e.message);
        throw e;
      }
    }
  }
  if (executa) {
    ctx.modoDeExecucao = porUnidade
      ? { tipo: 'por-unidade', motivo: 'cada unidade com código roda a própria suíte, com o adaptador do ecossistema dela, no diretório dela' }
      : { tipo: 'comando-unico', motivo: comandoUnico ?? 'o projeto tem uma unidade com código só (a raiz): um comando de teste, na raiz' };
    if (ctx.configuracao && unidadesDoArquivo) {
      ctx.configuracao.valores.unidades = { valor: unidadesDoArquivo, origem: NOME_DO_ARQUIVO };
    }
  }

  if (inv) {
    ctx.adaptadoresExecutados = porUnidade ? [] : adaptadoresExecutados(inv, v.comando, doArquivo);
    ctx.ecossistemas = descreverEcossistemas(inv, ctx.adaptadoresExecutados, ctx.comandoUsado, ctx.modoDeExecucao?.motivo);
  }
  if (porUnidade) {
    // O comando único detectado na raiz não vale: cada unidade tem o seu.
    ctx.comandoUsado = undefined;
    ctx.origemDoComando = undefined;
    if (ctx.configuracao) ctx.configuracao.valores.comandoDeTeste = { valor: null, origem: 'por unidade (veja as unidades)' };
  }

  if (comando === 'esteira' || comando === 'verificar') {
    ctx.esteira = d.auditarEsteira(dir, inv, { base: base ?? null });
  }

  if (porUnidade && (comando === 'verificar' || comando === 'provar')) {
    // A comparação vem antes da prova: com base, os defeitos de cada unidade caem nos arquivos alterados dela.
    if (comando === 'verificar' && base) {
      ctx.comparacao = d.compararComBase(dir, base);
      anexarSuspeitasDaBase(ctx);
    }
    const feito = await executarPorUnidade(
      ctx,
      d,
      { comando, dir, plano, configuradas, tempoLimiteMs, limite, provaDesligada, ambiente, progresso, isolamento: ctx.isolamento?.ativo ? ctx.isolamento : null },
      { ajustarComando: ajustar, executarTestes, motivoSemProva },
    );
    ctx.prova = feito.prova;
    let porDecisao = new Map();
    if (comando === 'verificar') {
      ctx.independentes = await verificacoesIndependentes(d, ctx, {
        inv,
        base,
        mutantes: (feito.prova?.mutantes ?? []).map((m) => ({ ...m, arquivo: m.unidade && m.unidade !== '.' && !m.arquivo.startsWith(`${m.unidade}/`) ? `${m.unidade}/${m.arquivo}` : m.arquivo })),
        criterios,
        gerador: v.gerador ?? null,
        consultarRegistro: Boolean(v['consultar-registro']),
        carregarDependencias: Boolean(v['carregar-dependencias']),
        alegacoes: prepararAlegacoes(v, dir, extra.alegacoes),
        testes: resumoDosTestesPorUnidade(feito.resultados),
        tempoLimiteMs,
        progresso,
      });
      const r = decidirPorUnidade({
        independentes: ctx.independentes,
        esteira: ctx.esteira,
        unidades: feito.resultados,
        provaDesligada,
        comparacao: ctx.comparacao,
        base,
        origemDoOrcamento: origemDe(v.mutantes, doArquivo.mutantes),
        reconhecidosPeloNome: inv.reconhecidosPeloNome ?? [],
      });
      const { porUnidade: decididas, ...agregada } = r;
      porDecisao = new Map(decididas.map((x) => [x.unidade, x]));
      Object.assign(ctx, agregada);
      codigo = CODIGO_DE_SAIDA[ctx.decisao];
    } else {
      for (const u of feito.resultados.filter((x) => x.executar)) {
        if (!u.comando) codigo = 2;
        else if (!u.prova?.executada) {
          ctx.avisos.push(`Unidade ${u.caminho === '.' ? 'raiz' : u.caminho} (${u.nome}): a prova não pôde rodar: ${u.prova?.motivoInconclusivo ?? 'motivo não registrado'}`);
          codigo = 2;
        }
      }
      if (feito.resultados.every((x) => !x.executar)) {
        ctx.avisos.push('Nenhuma unidade com código-fonte foi encontrada: a prova não pôde rodar.');
        codigo = 2;
      }
    }
    ctx.unidades = feito.resultados.map((u) => resumirUnidade(u, porDecisao.get(u)));
    ctx.ecossistemas = descreverEcossistemasPorUnidade(inv, feito.resultados);
    if (comando === 'verificar' && v['projeto-inteiro']) {
      const foco = feito.resultados.some((u) => REGRAS_DE_FOCO_NA_ALTERACAO.has(u.prova?.escopo?.regra));
      const motivoSem = motivoSemProjetoInteiro(base, foco, provaDesligada);
      if (motivoSem) {
        ctx.avisos.push(motivoSem);
      } else {
        const segunda = await executarPorUnidade(
          ctx,
          d,
          { comando, dir, plano, configuradas, tempoLimiteMs, limite, provaDesligada, ambiente, progresso, isolamento: ctx.isolamento?.ativo ? ctx.isolamento : null, semFoco: true, reaproveitar: feito.resultados },
          { ajustarComando: ajustar, executarTestes, motivoSemProva },
        );
        const ri = decidirPorUnidade({
          unidades: segunda.resultados,
          provaDesligada,
          comparacao: null,
          base: null,
          origemDoOrcamento: origemDe(v.mutantes, doArquivo.mutantes),
          reconhecidosPeloNome: inv.reconhecidosPeloNome ?? [],
        });
        const porU = new Map(ri.porUnidade.map((x) => [x.unidade, x]));
        ctx.projetoInteiro = {
          rotulo: ROTULO_DO_PROJETO_INTEIRO,
          decisao: ri.decisao,
          motivos: ri.motivos,
          naoVerificado: ri.naoVerificado,
          escopo: ri.escopo,
          unidades: segunda.resultados.map((u) => resumirUnidade(u, porU.get(u))),
        };
      }
    }
  } else if (comando === 'verificar') {
    let execucao = null;
    if (ctx.comandoUsado) {
      const ajuste = ajustar(ctx.comandoUsado, dir);
      ctx.comandoUsado = ajuste.comando;
      if (ajuste.nota) ctx.origemDoComando = `${ctx.origemDoComando}; executado com ${ajuste.nota}`;
      progresso?.(`Executando os testes: ${ctx.comandoUsado}`);
      execucao = await executarTestes(d, ctx, ctx.comandoUsado, tempoLimiteMs, ctx.adaptadoresExecutados);
      ctx.execucao = execucao;
    }
    const testesRodaram = execucao && !execucao.tempoEsgotado && !execucao.naoExecutavel && !execucao.erroDeExecucao && execucao.codigo === 0;
    // A comparação vem antes da prova: com base, os defeitos caem nos arquivos alterados.
    if (base) {
      ctx.comparacao = d.compararComBase(dir, base);
      anexarSuspeitasDaBase(ctx);
    }
    const comProva = ctx.adaptadoresExecutados.filter((a) => a.capacidades.prova);
    if (testesRodaram && !provaDesligada && comProva.length === 0) {
      ctx.prova = { executada: false, desligada: false, mutantes: [], motivoInconclusivo: motivoSemProva(ctx.adaptadoresExecutados, execucao) };
    } else if (testesRodaram && !provaDesligada) {
      ctx.prova = await d.provar(dir, {
        adaptadores: comProva,
        comando: ctx.comandoUsado,
        limite,
        tempoLimiteMs,
        registrar: (tipo, r) => ctx.registrador.registrar(tipo, r),
        progresso,
        ambiente,
        ...opcoesDeIsolamentoDaProva(ctx, ctx.adaptadoresExecutados[0] ?? GENERICO),
        arquivosAlterados: ctx.comparacao?.ok ? ctx.comparacao.arquivosDaAlteracao : null,
        linhasAlteradas: ctx.comparacao?.ok ? ctx.comparacao.linhasAlteradas : null,
        execucaoPrincipalPassou: true,
      });
    }
    ctx.independentes = await verificacoesIndependentes(d, ctx, {
      inv,
      base,
      mutantes: ctx.prova?.mutantes ?? [],
      criterios,
      gerador: v.gerador ?? null,
      consultarRegistro: Boolean(v['consultar-registro']),
      carregarDependencias: Boolean(v['carregar-dependencias']),
      alegacoes: prepararAlegacoes(v, dir, extra.alegacoes),
      testes: resumoDosTestes(execucao),
      tempoLimiteMs,
      progresso,
    });
    const r = decidir({
      independentes: ctx.independentes,
      esteira: ctx.esteira,
      investigacao: inv,
      ecossistemas: ctx.ecossistemas,
      execucao,
      comandoUsado: ctx.comandoUsado,
      provaDesligada,
      prova: ctx.prova,
      comparacao: ctx.comparacao,
      base,
      origemDoOrcamento: origemDe(v.mutantes, doArquivo.mutantes),
    });
    Object.assign(ctx, r);
    codigo = CODIGO_DE_SAIDA[ctx.decisao];
    if (v['projeto-inteiro']) {
      const motivoSem = motivoSemProjetoInteiro(base, REGRAS_DE_FOCO_NA_ALTERACAO.has(ctx.prova?.escopo?.regra), provaDesligada)
        ?? (!testesRodaram || comProva.length === 0 ? 'A opção --projeto-inteiro não teve efeito: os testes não passaram ou o adaptador não faz a prova de eficácia, então não há avaliação do projeto inteiro a fazer.' : null);
      if (motivoSem) {
        ctx.avisos.push(motivoSem);
      } else {
        const inteira = await d.provar(dir, {
          adaptadores: comProva,
          comando: ctx.comandoUsado,
          limite,
          tempoLimiteMs,
          registrar: (tipo, x) => ctx.registrador.registrar(tipo, x, { avaliacao: 'projeto-inteiro' }),
          progresso,
          ambiente,
          ...opcoesDeIsolamentoDaProva(ctx, ctx.adaptadoresExecutados[0] ?? GENERICO),
          execucaoPrincipalPassou: true,
        });
        const ri = decidir({
          investigacao: inv,
          ecossistemas: ctx.ecossistemas,
          execucao,
          comandoUsado: ctx.comandoUsado,
          provaDesligada,
          prova: inteira,
          comparacao: null,
          base: null,
          origemDoOrcamento: origemDe(v.mutantes, doArquivo.mutantes),
          ignorarComparacao: true,
        });
        ctx.projetoInteiro = {
          rotulo: ROTULO_DO_PROJETO_INTEIRO,
          decisao: ri.decisao,
          motivos: ri.motivos,
          naoVerificado: ri.naoVerificado,
          escopo: ri.escopo,
          prova: { ...inteira, resumo: resumirMutantes(inteira.mutantes) },
        };
      }
    }
  } else if (comando === 'provar') {
    if (!ctx.comandoUsado) {
      ctx.avisos.push('Sem comando de teste detectado e sem --comando: a prova não pôde rodar.');
      codigo = 2;
    } else {
      const ajuste = ajustar(ctx.comandoUsado, dir);
      ctx.comandoUsado = ajuste.comando;
      if (ajuste.nota) ctx.origemDoComando = `${ctx.origemDoComando}; executado com ${ajuste.nota}`;
      const comProva = ctx.adaptadoresExecutados.filter((a) => a.capacidades.prova);
      const isoDaProva = opcoesDeIsolamentoDaProva(ctx, ctx.adaptadoresExecutados[0] ?? GENERICO);
      ctx.prova = comProva.length === 0
        ? { executada: false, desligada: false, mutantes: [], motivoInconclusivo: motivoSemProva(ctx.adaptadoresExecutados, null) }
        : isoDaProva.bloqueio
          ? { executada: false, desligada: false, mutantes: [], motivoInconclusivo: `o isolamento pedido não está disponível: ${isoDaProva.bloqueio}` }
          : await d.provar(dir, {
            adaptadores: comProva,
            comando: ctx.comandoUsado,
            limite,
            tempoLimiteMs,
            registrar: (tipo, r) => ctx.registrador.registrar(tipo, r),
            progresso,
            ambiente,
            ...isoDaProva,
          });
      if (!ctx.prova.executada) {
        ctx.avisos.push(`A prova não pôde rodar: ${ctx.prova.motivoInconclusivo}`);
        codigo = 2;
      }
    }
  } else if (comando === 'comparar') {
    ctx.comparacao = d.compararComBase(dir, base);
    if (!ctx.comparacao.ok) {
      ctx.avisos.push(ctx.comparacao.erro);
      codigo = 3;
    }
  }

  if (ctx.isolamento) {
    ctx.isolamentoRelatorio = ctx.isolamento.descrever();
    if (ctx.isolamento.ativo && ctx.naoVerificado) {
      ctx.naoVerificado.push('Fuga do contêiner pelo kernel compartilhado e o que roda fora do contêiner (leitura do projeto, validação de sintaxe): o isolamento não foi auditado além da tabela do relatório.');
    }
  }
  const json = montarJson(ctx);
  // O ciclo automatizado acrescenta o seu bloco (e pode rebaixar a decisão) antes de o relatório e o histórico serem gravados.
  extra.aoMontar?.(json);
  if (comando === 'verificar' && json.decisao && json.decisao !== ctx.decisao) codigo = CODIGO_DE_SAIDA[json.decisao];
  let historico = null;
  if (comando === 'verificar') {
    if (v['sem-historico']) {
      json.historico = { ativo: false, motivo: 'desligado com --sem-historico' };
    } else {
      historico = { lido: lerHistorico(saida), resumo: resumirExecucao(json) };
      json.historico = compararComAnterior(historico.resumo, historico.lido);
    }
  }
  const hashes = gravarRelatorio(saida, json);
  if (historico) {
    const r = acrescentarAoHistorico(saida, historico.resumo, historico.lido, hashes);
    if (!r.ok) json.avisos.push(`O histórico não pôde ser gravado em ${saida}: ${r.erro}. A decisão não depende dele.`);
  }
  return { json, codigo, saida };
}

function linhasDeResumo(json, saida) {
  const L = [];
  L.push(`Contraprova ${json.motor.versao}: ${json.ciclo ? 'ciclo (verificar, agente, verificar...)' : json.comando}`);
  if (json.ciclo) L.push(...linhasDoCiclo(json.ciclo), '');
  L.push(...resumoEmTexto(montarResumoSimples(json)), '');
  const inv = json.investigacao;
  if (inv) {
    L.push(
      `Projeto: ecossistema ${inv.ecossistemas.join(', ') || (inv.reconhecidosPeloNome?.length ? `${inv.reconhecidosPeloNome.map((r) => r.nome).join(', ')} (reconhecido só pelo nome, sem adaptador especializado)` : 'não reconhecido')}; ` +
        `${json.unidades ? `execução por unidade (${json.unidades.filter((u) => u.executada).length} com código, ${json.unidades.filter((u) => !u.executada).length} ignorada(s))` : `comando de teste: ${json.comandoDeTeste ? json.comandoDeTeste.comando : 'nenhum detectado'}`}.`,
    );
    L.push(
      `Observado sem executar (alegações do projeto): ${inv.totais.arquivosDeTeste} arquivo(s) de teste, ` +
        `cerca de ${inv.totais.testesEstimados} teste(s), ${inv.totais.testesIgnorados} ignorado(s), ` +
        `${inv.totais.arquivosSemAssercao} arquivo(s) sem asserção reconhecível.`,
    );
    for (const a of inv.inventario.filter((x) => x.semAssercao)) L.push(`  - sem asserção reconhecível: ${a.arquivo}`);
    for (const o of inv.observacoes) L.push(`  - ${o}`);
    L.push(...linhasDeSinais(inv.sinais));
  }
  if (json.configuracao?.arquivo) {
    const c = json.configuracao;
    L.push(`Configuração: ${c.arquivo} (sha256 ${c.sha256.slice(0, 16)}...). ${c.aviso}`);
  }
  for (const e of json.execucoes.filter((x) => x.tipo === 'testes')) {
    L.push(`Testes executados de verdade${e.unidade ? ` (unidade ${e.unidade === '.' ? 'raiz' : e.unidade}, ${e.ecossistema})` : ''}: código de saída ${e.tempoEsgotado ? 'tempo esgotado' : e.codigoDeSaida}, em ${formatarDuracao(e.duracaoMs)}.`);
  }
  if (json.unidades) {
    L.push('Unidades (cada uma executada separadamente, com o adaptador do ecossistema dela):');
    for (const u of json.unidades) {
      const nome = `${u.caminho === '.' ? 'raiz' : u.caminho} (${u.ecossistema.nome})`;
      if (!u.executada) {
        L.push(`  - ${nome}: ignorada, ${u.motivoSemExecucao}.`);
        continue;
      }
      const s = u.prova?.executada ? u.prova.resumo : null;
      L.push(
        `  - ${nome}: ${u.decisao ? u.decisao.toUpperCase() : 'sem decisão (só prova)'}` +
          (s ? `; prova: ${s.detectados} de ${s.validos} defeitos válidos detectados, ${s.naoDetectados} não detectados, ${s.tempoEsgotado} por tempo esgotado, ${s.invalidos} inválidos` : u.prova ? `; prova não rodou: ${u.prova.motivoInconclusivo}` : '') +
          '.',
      );
      for (const m of u.prova?.mutantes?.filter((x) => x.resultado === 'não detectado') ?? []) L.push(`      lacuna: ${m.arquivo}:${m.linha} (${m.troca})`);
    }
  } else if (json.prova?.executada) {
    const s = json.prova.resumo;
    L.push(
      `Prova de eficácia: ${s.detectados} de ${s.validos} defeitos válidos detectados, ${s.naoDetectados} não detectados, ` +
        `${s.tempoEsgotado} por tempo esgotado (não comprovado), ${s.invalidos} inválidos (o código nem carregou), ${s.erros} com erro.`,
    );
    for (const m of json.prova.mutantes.filter((x) => x.resultado === 'não detectado')) {
      L.push(`  - lacuna: ${m.arquivo}:${m.linha} (${m.troca})`);
    }
    for (const m of json.prova.mutantes.filter((x) => x.resultado === 'tempo esgotado')) {
      L.push(`  - possível defeito detectado por travamento, não comprovado: ${m.arquivo}:${m.linha} (${m.troca})`);
    }
  } else if (json.prova?.motivoInconclusivo) {
    L.push(`Prova de eficácia não rodou: ${json.prova.motivoInconclusivo}`);
  }
  if (json.esteira) {
    L.push(...linhasDaEsteira(json.esteira));
  }
  if (json.comparacao) {
    if (!json.comparacao.ok) L.push(`Comparação não feita: ${json.comparacao.erro}`);
    else {
      if (json.baseEscolhida) L.push(`Base: ${json.baseEscolhida.explicacao}.`);
      const contadas = suspeitasContadas(json.comparacao).length;
      const informativas = json.comparacao.suspeitas.length - contadas;
      L.push(`Comparação com "${json.comparacao.base}": ${contadas} suspeita(s) (suspeita não é condenação)${informativas > 0 ? `, mais ${informativas} mudança(s) só informativa(s)` : ''}.`);
      for (const s of json.comparacao.suspeitas) L.push(`  - ${s.classe ? `[${s.classe}] ` : ''}${s.arquivo}: ${s.descricao}`);
    }
  }
  if (json.baseEscolhida && !json.comparacao?.ok) L.push(`Base: ${json.baseEscolhida.explicacao}.`);
  if (json.independentes) L.push(...linhasDeIndependentes(json.independentes));
  if (json.historico?.ativo) L.push(...linhasDoHistorico(json.historico));
  for (const a of json.avisos) L.push(`Aviso: ${a}`);
  if (json.decisao) {
    L.push('', `Decisão: ${json.decisao.toUpperCase()}`);
    for (const m of json.motivos) L.push(`  - ${m}`);
    L.push(`Escopo da decisão: ${json.escopo.descricao}.`);
    L.push(`O que não foi verificado: ${json.naoVerificado.length} item(ns), listados no relatório.`);
    if (json.projetoInteiro) {
      L.push('', `Projeto inteiro, por amostra (avaliação separada): ${json.projetoInteiro.decisao.toUpperCase()}. Não muda a decisão acima nem o código de saída.`);
      for (const m of json.projetoInteiro.motivos.slice(0, 5)) L.push(`  - ${m}`);
    }
    if (json.prova && !json.prova.executada && json.prova.desligada) L.push('ATENÇÃO: a prova de eficácia foi desligada; a eficácia dos testes NÃO foi verificada.');
  }
  L.push(`Relatório: ${path.join(saida, 'relatorio.md')}`);
  if (json.execucoes.length > 0) L.push('A saída dos testes foi gravada localmente em execucoes/ e pode conter o que o próprio teste imprime.');
  L.push(FRASE_DE_AUTORIDADE);
  return L;
}

const ROTULO_DA_PARADA = {
  aprovado: 'aprovado',
  enfraquecimento: 'enfraquecimento da verificação (decisão inconclusiva)',
  'sem-progresso': 'sem progresso',
  'agente-falhou': 'o agente falhou',
  limite: 'limite de chamadas do agente',
};

function linhasDoCiclo(c) {
  const L = [`Ciclo automatizado (até ${c.maximoDeCiclos} chamada(s) do agente "${c.agente}"): ${c.verificacoes.length} verificação(ões), ${c.agentes.length} chamada(s) do agente.`];
  for (const x of c.verificacoes) {
    L.push(`  - verificação ${x.numero}${x.numero === 0 ? ' (inicial)' : ` (depois da chamada ${x.numero} do agente)`}: ${x.decisao.toUpperCase()}${x.novosEnfraquecimentos.length > 0 ? `, com ${x.novosEnfraquecimentos.length} enfraquecimento(s) novo(s)` : ''}.`);
    const a = c.agentes[x.numero];
    if (a) L.push(`  - agente, chamada ${a.ciclo}: ${a.tempoEsgotado ? 'passou do tempo limite' : a.naoExecutavel ? 'comando não existe' : a.erroDeExecucao ? `erro (${a.erroDeExecucao})` : `código de saída ${a.codigoDeSaida}`}, em ${formatarDuracao(a.duracaoMs)}${a.arvoreMudou === false ? ', sem alterar nenhum arquivo' : ''}.`);
  }
  if (c.parada) L.push(`  Parou: ${ROTULO_DA_PARADA[c.parada.motivo] ?? c.parada.motivo}. ${c.parada.descricao}.`);
  L.push(`  Base do ciclo: ${c.base.origem}${c.base.ref ? ` (${String(c.base.ref).slice(0, 12)})` : ''}.`, `  Aviso: ${c.aviso}`);
  return L;
}

/**
 * "ciclo": verificar, chamar o agente da pessoa com o relatório, verificar de novo (R23, R24). O agente roda na máquina, sem isolamento.
 * A base das rodadas depois do agente fica fixa (o commit do início), para o enfraquecimento aparecer mesmo que o agente comite.
 */
async function ciclo(v, dir, saida, d, io) {
  if (v.agente === undefined || v.agente.trim() === '') throw new ErroDeUso('O comando "ciclo" exige --agente "<comando>", o comando do seu agente (por exemplo --agente "node meu-agente.js").');
  const maximo = lerNumero(v['max-ciclos'], 'max-ciclos', PADRAO_DE_CICLOS, { inteiro: true });
  if (maximo > MAXIMO_DE_CICLOS) throw new ErroDeUso(`--max-ciclos aceita no máximo ${MAXIMO_DE_CICLOS}.`);
  const tempoDoAgente = lerNumero(v['tempo-limite-agente'], 'tempo-limite-agente', PADRAO_DO_TEMPO_DO_AGENTE_SEGUNDOS);
  if (v['sem-base']) throw new ErroDeUso('O ciclo não aceita --sem-base: sem base não há como perceber que o agente enfraqueceu a verificação.');
  if (v['sem-prova']) throw new ErroDeUso('O ciclo não aceita --sem-prova: sem a prova de eficácia a decisão nunca é aprovada, e o ciclo não teria como terminar.');
  const head = resolverCommit(dir, 'HEAD');
  if (!head) throw new ErroDeUso('O ciclo precisa de um repositório git com ao menos um commit: é com ele que o motor percebe se o agente enfraqueceu a verificação.');
  const config = lerArquivoDeConfiguracao(dir);

  const pasta = path.join(saida, NOME_DA_PASTA_DO_CICLO);
  fs.rmSync(pasta, { recursive: true, force: true });
  fs.mkdirSync(pasta, { recursive: true });

  // A verificação inicial usa a base de sempre; as seguintes usam uma base fixa.
  let baseFixa;
  let origemDaBase;
  const linhaDeBase = v.base ? null : lerLinhaDeBase(dir);
  if (v.base) {
    baseFixa = v.base;
    origemDaBase = 'passada com --base';
  } else if (linhaDeBase) {
    baseFixa = linhaDeBase.ref;
    origemDaBase = 'linha de base gravada pelo "iniciar"';
  } else {
    const escolha = escolherBaseAutomatica(dir);
    if (escolha.commit) {
      baseFixa = escolha.commit;
      origemDaBase = `escolha automática (${escolha.regra}), fixada no commit do início do ciclo`;
    } else {
      baseFixa = head;
      origemDaBase = 'o HEAD do início do ciclo (nenhuma base automática se aplicava; a verificação inicial avalia o projeto inteiro por amostra e as seguintes só o que o agente mudou)';
    }
  }
  const estado = {
    agente: v.agente,
    maximo,
    tempoLimiteDoAgenteSegundos: tempoDoAgente,
    base: { ref: baseFixa, origem: origemDaBase },
    verificacoes: [],
    agentes: [],
  };
  const progresso = io.stderr.isTTY && !v.json ? (t) => io.stderr.write(`${t}\n`) : () => {};
  let anterior = null;
  let ultimo = null;
  let alegacoesDoAgente = null;
  for (let n = 0; n <= maximo; n += 1) {
    let parada = null;
    progresso(n === 0 ? 'Ciclo: verificação inicial' : `Ciclo: verificando depois da chamada ${n} do agente`);
    ultimo = await rodar('verificar', n === 0 ? { ...v } : { ...v, base: baseFixa }, dir, saida, d, io, {
      alegacoes: alegacoesDoAgente,
      aoMontar: (j) => {
        parada = avaliarParada({ json: j, numero: n, maximo, anterior, agente: estado.agentes.at(-1) ?? null });
        aplicarAoRelatorio(j, estado, parada);
      },
    });
    anterior = { chave: parada.chave, enfraquecimentos: parada.enfraquecimentos };
    if (parada.parar) break;

    progresso(`Ciclo: chamando o agente (${n + 1} de ${maximo}): ${v.agente}`);
    const antes = instantaneoDaArvore(dir);
    const r = await d.executar(v.agente, {
      cwd: dir,
      tempoLimiteMs: tempoDoAgente * 1000,
      ambiente: {
        herdar: Boolean(v['herdar-ambiente']),
        extras: config.existe ? (config.dados.ambiente ?? []) : [],
        definidas: { CONTRAPROVA_RELATORIO: path.join(saida, 'relatorio.json'), CONTRAPROVA_CICLO: String(n + 1), CONTRAPROVA_MAX_CICLOS: String(maximo) },
      },
      entrada: entradaDoAgente(ultimo.json),
    });
    const depois = instantaneoDaArvore(dir);
    alegacoesDoAgente = alegacoesNaSaidaDoAgente(r.saida);
    const nome = `agente-${n + 1}.txt`;
    fs.writeFileSync(path.join(pasta, nome), r.saida, 'utf8');
    estado.agentes.push({
      ciclo: n + 1,
      comando: v.agente,
      codigoDeSaida: r.codigo,
      tempoEsgotado: r.tempoEsgotado,
      naoExecutavel: r.naoExecutavel,
      erroDeExecucao: r.erroDeExecucao,
      duracaoMs: r.duracaoMs,
      saidaTruncada: r.truncada,
      arquivoDeSaida: `${NOME_DA_PASTA_DO_CICLO}/${nome}`,
      sha256DaSaida: sha256(r.saida),
      arvoreMudou: antes.ok && depois.ok ? antes.hash !== depois.hash : null,
    });
  }
  return ultimo;
}

const LIMITE_DE_LINHAS_DO_DIFF = 2000;

/** "aceitar": passo da pessoa. Move refs/contraprova/base para o HEAD depois de mostrar o diff dos testes e de confirmar. */
async function aceitar(v, dir, io, d) {
  if (!v.sim && !io.stdin?.isTTY) {
    io.stderr.write('Erro de uso: o "aceitar" é um passo da pessoa e precisa de um terminal interativo para confirmar. Sem terminal, recusado (use --sim só se a própria pessoa estiver rodando o comando e já tiver revisado o diff dos testes).\n');
    return 3;
  }
  const p = prepararAceite(dir);
  if (!p.ok) {
    io.stderr.write(`Erro de uso: ${p.erro}\n`);
    return 3;
  }
  const L = [`Linha de base atual: ${p.anterior}`, `HEAD (nova linha de base): ${p.novo}`, ''];
  if (p.deTeste.length === 0) {
    L.push('Nenhum arquivo de teste nem o contraprova.json mudou desde a linha de base.');
  } else {
    L.push(`Arquivos de teste (e contraprova.json) alterados desde a linha de base: ${p.deTeste.length}`, ...p.deTeste.map((f) => `  - ${f}`), '', 'Diff dos testes:');
    const linhas = p.diff.split('\n');
    L.push(...linhas.slice(0, LIMITE_DE_LINHAS_DO_DIFF));
    if (linhas.length > LIMITE_DE_LINHAS_DO_DIFF) L.push(`... diff cortado em ${LIMITE_DE_LINHAS_DO_DIFF} linhas; veja o resto com: git diff ${REF_BASE} HEAD`);
  }
  io.stdout.write(`${L.join('\n')}\n`);
  if (!v.sim) {
    const rl = readline.createInterface({ input: io.stdin, output: io.stdout });
    const resposta = (await rl.question('Você revisou esse diff e aceita mover a linha de base para o HEAD? [s/N] ')).trim().toLowerCase();
    rl.close();
    if (!['s', 'sim', 'y', 'yes'].includes(resposta)) {
      io.stdout.write('Nada foi alterado.\n');
      return 1;
    }
  }
  const r = efetivarAceite(dir, p.novo);
  if (!r.ok) {
    io.stderr.write(`Erro: o git recusou mover a referência: ${r.erro}\n`);
    return 2;
  }
  io.stdout.write(`${REF_BASE} agora aponta para ${p.novo}.\n`);
  if (lerTrava(dir)) {
    const inv = d.investigar(dir);
    const perm = aplicarTravaClaude(dir, inv.inventario.map((a) => a.arquivo));
    if (perm.situacao === 'nao-alterado') {
      registrarBaseNaTrava(dir);
      io.stdout.write(`Aviso: as regras de permissão não foram atualizadas: ${perm.motivo}.\n`);
    } else {
      io.stdout.write(`Regras de permissão do Claude Code atualizadas (${perm.arquivo} ${perm.situacao}; ${perm.arquivosTravados} arquivo(s) de teste travado(s)). Commite essa mudança.\n`);
    }
  } else {
    io.stdout.write('As regras de permissão do Claude Code não estavam instaladas por este projeto; nada foi atualizado nelas (rode "iniciar --skill-claude" para criá-las).\n');
  }
  return 0;
}

export async function main(argv, io = { stdout: process.stdout, stderr: process.stderr, stdin: process.stdin }, deps = {}) {
  const d = {
    investigar: investigarPadrao,
    executar: executarPadrao,
    provar: provarPadrao,
    auditarEsteira: auditarEsteiraPadrao,
    compararComBase: compararPadrao,
    ...deps,
  };
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPCOES, allowPositionals: true, strict: true });
  } catch (e) {
    io.stderr.write(`Erro de uso: ${e.message}\nUse --ajuda para ver as opções.\n`);
    return 3;
  }
  const { values: v, positionals } = parsed;
  if (v.ajuda) {
    io.stdout.write(AJUDA);
    return 0;
  }
  if (v.versao) {
    io.stdout.write(`${VERSAO}\n`);
    return 0;
  }
  const [digitado, dirArg = '.', ...resto] = positionals;
  const comando = SINONIMOS[digitado] ?? digitado;
  if (!comando || !COMANDOS.includes(comando) || resto.length > 0) {
    io.stderr.write(`Erro de uso: ${!comando ? 'faltou o comando' : resto.length ? 'argumentos demais' : `comando desconhecido "${comando}"`}.\n\n${AJUDA}`);
    return 3;
  }
  for (const nome of ['agente', 'max-ciclos', 'tempo-limite-agente']) {
    if (v[nome] !== undefined && comando !== 'ciclo') {
      io.stderr.write(`Erro de uso: a opção --${nome} só vale no comando "ciclo".\n`);
      return 3;
    }
  }
  const dir = path.resolve(dirArg);
  if (!diretorioValido(dir)) {
    io.stderr.write(`Erro de uso: o diretório "${dirArg}" não existe.\n`);
    return 3;
  }
  const saida = v.saida ? path.resolve(v.saida) : path.join(dir, '.contraprova');

  if (comando === 'mcp') {
    const opcoes = Object.keys(v);
    if (opcoes.length > 0) {
      io.stderr.write(`Erro de uso: o comando "mcp" não aceita opções (recebeu ${opcoes.map((o) => `--${o}`).join(', ')}). O servidor atende só a pasta informada e o que os agentes podem pedir é limitado de propósito.\n`);
      return 3;
    }
    return servirMcp({ dir, io, versao: VERSAO, main: (argv, io2) => main(argv, io2, deps) });
  }

  if (comando === 'aceitar') {
    try {
      return await aceitar(v, dir, io, d);
    } catch (e) {
      io.stderr.write(`Erro interno do motor: ${e?.message ?? e}
`);
      return 2;
    }
  }

  if (comando === 'iniciar') {
    try {
      const r = iniciar(v, dir, d);
      io.stdout.write(
        v.json
          ? `${JSON.stringify({ comando: 'iniciar', nivelDeAutoridade: 'consultivo local', investigacao: r.inv, comandoDeTeste: r.comando ? { comando: r.comando, origem: r.origem } : null, configuracao: r.config, skills: r.skills, trava: r.trava, gitignoreJaIgnoraSaida: r.ignoraSaida }, null, 2)}\n`
          : `${linhasDeIniciar(r, dir).join('\n')}\n`,
      );
      return 0;
    } catch (e) {
      if (e instanceof ErroDeUso) {
        io.stderr.write(`Erro de uso: ${e.message}\n`);
        return 3;
      }
      io.stderr.write(`Erro interno do motor: ${e?.message ?? e}\n`);
      return 2;
    }
  }

  try {
    const { json, codigo } = comando === 'ciclo' ? await ciclo(v, dir, saida, d, io) : await rodar(comando, v, dir, saida, d, io);
    io.stdout.write(v.json ? `${JSON.stringify(json, null, 2)}\n` : `${linhasDeResumo(json, saida).join('\n')}\n`);
    return codigo;
  } catch (e) {
    if (e instanceof ErroDeUso) {
      io.stderr.write(`Erro de uso: ${e.message}\n`);
      return 3;
    }
    // Falha segura: erro interno nunca é aprovação.
    io.stderr.write(`Erro interno do motor: ${e?.message ?? e}\n`);
    const motivo = 'Erro interno do motor: por falha segura, a decisão é inconclusivo.';
    io.stdout.write(
      v.json
        ? `${JSON.stringify({ versaoDoEsquema: 1, decisao: 'inconclusivo', motivos: [motivo], nivelDeAutoridade: 'consultivo local' }, null, 2)}\n`
        : `Decisão: INCONCLUSIVO\n  - ${motivo}\n${FRASE_DE_AUTORIDADE}\n`,
    );
    return 2;
  }
}
