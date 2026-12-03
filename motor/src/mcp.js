// Servidor MCP local do Contraprova, por stdio e sem dependências.
// Protocolo: JSON-RPC 2.0, uma mensagem por linha, conforme a especificação MCP de 2025-11-25 (lida em 2026-12-03):
//   https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle
//   https://modelcontextprotocol.io/specification/2025-11-25/basic/transports (seção stdio)
//   https://modelcontextprotocol.io/specification/2025-11-25/server/tools
// A revisão de 2026-07-28 (sem "initialize", com "server/discover") NÃO está implementada: ela foi lida só no índice e na página do
// stdio, e o servidor atende as revisões 2025-11-25, 2025-06-18, 2025-03-26 e 2024-11-05, que usam "initialize".
// O servidor atende UM projeto, o da pasta com que foi iniciado. As ferramentas não recebem caminho, comando de teste, gerador,
// agente nem herança de ambiente: o que o agente de IA pode pedir é investigar, verificar (com as opções principais) e ler o último
// relatório. Não existe ferramenta para "aceitar" a linha de base nem para sobrescrever o contraprova.json.
// O servidor não escreve no projeto: só em .contraprova/ (relatório, histórico e saída das execuções). Os testes que o "verificar"
// executa são os do próprio projeto, com o que eles fizerem.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { FRASE_DE_AUTORIDADE } from './decidir.js';
import { montarResumoSimples, resumoEmTexto } from './resumo.js';

export const VERSOES_DO_PROTOCOLO = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
export const LIMITE_DO_TEXTO = 200_000;
const LIMITE_DO_ARQUIVO = 64 * 1024 * 1024;

const ERRO = { parse: -32700, requisicaoInvalida: -32600, metodoInexistente: -32601, parametrosInvalidos: -32602, interno: -32603 };

const INSTRUCOES =
  'Contraprova: verifica o trabalho de agentes de IA com evidência executada, sem confiar na palavra de quem escreveu o código. ' +
  'Use "investigar" para ler o projeto sem executar nada, "verificar" para a decisão (aprovado, bloqueado ou inconclusivo) e "relatorio" para reler a última. ' +
  'Inconclusivo não é aprovação. Nível consultivo local: o resultado recomenda, não impede. Não há ferramenta para aceitar a linha de base nem para mudar a configuração: isso é decisão da pessoa.';

const SEM_PARAMETROS = { type: 'object', properties: {}, additionalProperties: false };

export const FERRAMENTAS = [
  {
    name: 'investigar',
    title: 'Investigar o projeto',
    description:
      'Lê o projeto sem executar nada dele: ecossistema, comando de teste detectado, inventário de testes, testes ignorados e sem asserção, workflows e sinais de implementação incompleta ou simulada. Não emite decisão.',
    inputSchema: SEM_PARAMETROS,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'verificar',
    title: 'Verificar o projeto',
    description:
      'Executa os testes do projeto de verdade, prova que eles conseguem falhar (introduz defeitos numa cópia), audita a esteira, confere imports e documentação, audita mocks e compara com a base. Devolve a decisão: aprovado, bloqueado ou inconclusivo (inconclusivo não é aprovação). Pode levar minutos. Escreve só em .contraprova/. Usa o comando de teste do próprio projeto: não aceita outro.',
    inputSchema: {
      type: 'object',
      properties: {
        base: { type: 'string', description: 'Referência git (branch, tag ou commit) para comparar. Sem ela, o motor escolhe sozinho e diz qual escolheu.' },
        sem_base: { type: 'boolean', description: 'Não usar base: a prova usa o projeto inteiro por amostra.' },
        mutantes: { type: 'integer', minimum: 1, description: 'Quantidade de defeitos introduzidos na prova (padrão 10). Menos que o padrão nunca aprova.' },
        sem_prova: { type: 'boolean', description: 'Pular a prova de eficácia. A decisão nunca é aprovada nesse caso.' },
        tempo_limite: { type: 'integer', minimum: 1, description: 'Tempo máximo de cada execução, em segundos (padrão 600).' },
        isolamento: { type: 'string', enum: ['nenhum', 'conteiner'], description: '"conteiner" roda o código dentro de um contêiner Docker ou Podman, sem rede. Se não estiver disponível, o resultado é inconclusivo.' },
        projeto_inteiro: { type: 'boolean', description: 'Com base, avalia também o projeto inteiro por amostra, em campo separado.' },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'relatorio',
    title: 'Ler o último relatório',
    description: 'Lê o último relatório gravado em .contraprova/ (por "verificar" ou "investigar"), sem executar nada.',
    inputSchema: {
      type: 'object',
      properties: {
        formato: { type: 'string', enum: ['resumo', 'markdown', 'json'], description: '"resumo" (padrão): resumo em linguagem simples e decisão. "markdown": o relatório completo, cortado se muito grande. "json": um subconjunto estruturado (decisão, motivos, o que não foi verificado).' },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
];

const texto = (t) => [{ type: 'text', text: t }];
const resultadoDeErro = (mensagem) => ({ content: texto(mensagem), isError: true });
const cortar = (t, n = LIMITE_DO_TEXTO) => (t.length > n ? `${t.slice(0, n)}\n\n[texto cortado em ${n} caracteres; o arquivo completo está em .contraprova/]` : t);

/** Valida os argumentos de "verificar" e os converte nas opções da CLI. Devolve { argv } ou { erro }. */
export function argumentosDoVerificar(a) {
  const permitidas = new Set(['base', 'sem_base', 'mutantes', 'sem_prova', 'tempo_limite', 'isolamento', 'projeto_inteiro']);
  for (const k of Object.keys(a)) if (!permitidas.has(k)) return { erro: `Argumento desconhecido: "${k}". Os aceitos são: ${[...permitidas].join(', ')}.` };
  const argv = [];
  if (a.base !== undefined) {
    // Referência git: nunca começa com "-" (viraria uma opção do git) e só tem caracteres de nome de referência.
    if (typeof a.base !== 'string' || !/^[A-Za-z0-9_][A-Za-z0-9._/@~^-]{0,199}$/.test(a.base)) return { erro: 'Argumento "base" inválido: use o nome de uma branch, tag ou commit, sem espaços e sem começar por "-".' };
    argv.push('--base', a.base);
  }
  for (const [nome, flag] of [['sem_base', '--sem-base'], ['sem_prova', '--sem-prova'], ['projeto_inteiro', '--projeto-inteiro']]) {
    if (a[nome] === undefined) continue;
    if (typeof a[nome] !== 'boolean') return { erro: `Argumento "${nome}" precisa ser verdadeiro ou falso.` };
    if (a[nome]) argv.push(flag);
  }
  for (const [nome, flag] of [['mutantes', '--mutantes'], ['tempo_limite', '--tempo-limite']]) {
    if (a[nome] === undefined) continue;
    if (!Number.isInteger(a[nome]) || a[nome] < 1 || a[nome] > 100000) return { erro: `Argumento "${nome}" precisa ser um número inteiro maior que zero.` };
    argv.push(flag, String(a[nome]));
  }
  if (a.isolamento !== undefined) {
    if (!['nenhum', 'conteiner'].includes(a.isolamento)) return { erro: 'Argumento "isolamento" precisa ser "nenhum" ou "conteiner".' };
    argv.push('--isolamento', a.isolamento);
  }
  if (a.sem_base === true && a.base !== undefined) return { erro: 'Use "base" ou "sem_base", não os dois.' };
  return { argv };
}

/** O que a ferramenta devolve para uma decisão: texto em linguagem simples e o conteúdo estruturado. */
export function resultadoDeDecisao(json, codigo) {
  const linhas = [`Decisão: ${String(json.decisao).toUpperCase()} (código de saída ${codigo}).`, ...resumoEmTexto(montarResumoSimples(json)), ''];
  if (json.motivos?.length) linhas.push('Motivos:', ...json.motivos.slice(0, 12).map((m) => `- ${m}`), '');
  if (json.escopo?.descricao) linhas.push(`Escopo da decisão: ${json.escopo.descricao}.`);
  linhas.push('Relatório completo: .contraprova/relatorio.md (e relatorio.json).', FRASE_DE_AUTORIDADE);
  return {
    content: texto(cortar(linhas.join('\n'))),
    structuredContent: {
      decisao: json.decisao,
      codigoDeSaida: codigo,
      motivos: json.motivos ?? [],
      naoVerificado: json.naoVerificado ?? [],
      escopo: json.escopo?.descricao ?? null,
      nivelDeAutoridade: json.nivelDeAutoridade ?? 'consultivo local',
      relatorio: { markdown: '.contraprova/relatorio.md', json: '.contraprova/relatorio.json' },
    },
    isError: false,
  };
}

function lerRelatorio(dir) {
  const arquivo = path.join(dir, '.contraprova', 'relatorio.json');
  let st;
  try {
    st = fs.statSync(arquivo);
  } catch {
    return { erro: 'Ainda não há relatório: rode "verificar" ou "investigar" primeiro.' };
  }
  if (!st.isFile() || st.size > LIMITE_DO_ARQUIVO) return { erro: 'O relatório existe, mas não pôde ser lido (não é um arquivo comum ou passa de 64 MiB).' };
  try {
    return { json: JSON.parse(fs.readFileSync(arquivo, 'utf8')) };
  } catch {
    return { erro: 'O relatório existe, mas não é um JSON válido.' };
  }
}

function ferramentaRelatorio(dir, a) {
  for (const k of Object.keys(a)) if (k !== 'formato') return resultadoDeErro(`Argumento desconhecido: "${k}". O único aceito é "formato".`);
  const formato = a.formato ?? 'resumo';
  if (!['resumo', 'markdown', 'json'].includes(formato)) return resultadoDeErro('Argumento "formato" precisa ser "resumo", "markdown" ou "json".');
  const r = lerRelatorio(dir);
  if (r.erro) return resultadoDeErro(r.erro);
  const j = r.json;
  if (formato === 'markdown') {
    try {
      return { content: texto(cortar(fs.readFileSync(path.join(dir, '.contraprova', 'relatorio.md'), 'utf8'))), isError: false };
    } catch {
      return resultadoDeErro('O relatório em Markdown não existe em .contraprova/relatorio.md.');
    }
  }
  const compacto = {
    comando: j.comando,
    geradoEm: j.geradoEm,
    decisao: j.decisao ?? null,
    motivos: j.motivos ?? [],
    naoVerificado: j.naoVerificado ?? [],
    escopo: j.escopo?.descricao ?? null,
    avisos: j.avisos ?? [],
    suspeitasIndependentes: j.independentes?.suspeitas ?? null,
    observacoesIndependentes: j.independentes?.observacoes ?? null,
    prova: j.prova?.executada ? j.prova.resumo : { executada: false },
    nivelDeAutoridade: j.nivelDeAutoridade ?? 'consultivo local',
  };
  if (formato === 'json') return { content: texto(cortar(JSON.stringify(compacto, null, 2))), structuredContent: compacto, isError: false };
  const linhas = [j.decisao ? `Decisão: ${String(j.decisao).toUpperCase()}.` : `Comando "${j.comando}": sem decisão (só lê ou mede).`, ...resumoEmTexto(montarResumoSimples(j)), '', `Gerado em ${j.geradoEm}. Relatório completo: .contraprova/relatorio.md.`, FRASE_DE_AUTORIDADE];
  return { content: texto(cortar(linhas.join('\n'))), structuredContent: compacto, isError: false };
}

function capturar() {
  const partes = { stdout: [], stderr: [] };
  const fluxo = (nome) => ({ write: (t) => { partes[nome].push(String(t)); return true; }, isTTY: false });
  return { io: { stdout: fluxo('stdout'), stderr: fluxo('stderr'), stdin: { isTTY: false } }, texto: (nome) => partes[nome].join('') };
}

/**
 * Atende o protocolo na entrada e na saída recebidas. Termina quando a entrada fecha e as chamadas em andamento acabam.
 * @param {object} o
 * @param {string} o.dir Pasta do projeto atendido.
 * @param {{stdin: NodeJS.ReadableStream, stdout: {write: Function}, stderr: {write: Function}}} o.io
 * @param {string} o.versao Versão do Contraprova.
 * @param {(argv: string[], io: object) => Promise<number>} o.main A CLI, para rodar "investigar" e "verificar" como na linha de comando.
 */
export function servirMcp({ dir, io, versao, main }) {
  return new Promise((resolver) => {
    let recebeuInitialize = false;
    let ocupado = false;
    const pendentes = new Set();
    const enviar = (msg) => io.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`);
    const erro = (id, code, message, data) => enviar({ id: id ?? null, error: { code, message, ...(data !== undefined ? { data } : {}) } });
    const log = (t) => io.stderr.write(`[contraprova mcp] ${t}\n`);

    async function chamarFerramenta(nome, args) {
      if (nome === 'relatorio') return ferramentaRelatorio(dir, args);
      if (ocupado) return resultadoDeErro('Já existe uma chamada de "investigar" ou "verificar" em andamento neste servidor. Espere terminar e tente de novo.');
      ocupado = true;
      try {
        let argv;
        if (nome === 'investigar') {
          if (Object.keys(args).length > 0) return resultadoDeErro('A ferramenta "investigar" não recebe argumentos.');
          argv = ['investigar', dir, '--json'];
        } else {
          const v = argumentosDoVerificar(args);
          if (v.erro) return resultadoDeErro(v.erro);
          argv = ['verificar', dir, '--json', ...v.argv];
        }
        const cap = capturar();
        const codigo = await main(argv, cap.io);
        const bruto = cap.texto('stdout');
        let json = null;
        try {
          json = JSON.parse(bruto);
        } catch {
          // a saída não era um relatório: vira erro abaixo
        }
        if (codigo === 3 || !json) return resultadoDeErro(`O Contraprova não rodou (código de saída ${codigo}): ${cortar(cap.texto('stderr') || bruto || 'sem mensagem', 2000)}`);
        if (nome === 'investigar') {
          const inv = json.investigacao;
          const linhas = [
            'Investigação (nada do projeto foi executado):',
            ...resumoEmTexto(montarResumoSimples(json)),
            '',
            `Ecossistemas: ${inv?.ecossistemas?.join(', ') || 'não reconhecido'}. Comando de teste: ${json.comandoDeTeste?.comando ?? 'nenhum detectado'}.`,
            `Testes: ${inv?.totais?.arquivosDeTeste ?? 0} arquivo(s), cerca de ${inv?.totais?.testesEstimados ?? 0} teste(s), ${inv?.totais?.testesIgnorados ?? 0} ignorado(s), ${inv?.totais?.arquivosSemAssercao ?? 0} arquivo(s) sem asserção reconhecível; sinais de implementação incompleta: ${inv?.sinais?.total ?? 0}.`,
            'Relatório completo: .contraprova/relatorio.md.',
            FRASE_DE_AUTORIDADE,
          ];
          return {
            content: texto(cortar(linhas.join('\n'))),
            structuredContent: { ecossistemas: inv?.ecossistemas ?? [], comandoDeTeste: json.comandoDeTeste?.comando ?? null, totais: inv?.totais ?? null, sinais: inv?.sinais?.total ?? 0, relatorio: { markdown: '.contraprova/relatorio.md', json: '.contraprova/relatorio.json' } },
            isError: false,
          };
        }
        return resultadoDeDecisao(json, codigo);
      } catch (e) {
        return resultadoDeErro(`Erro interno do servidor: ${e?.message ?? e}. Por falha segura, nenhuma decisão foi produzida.`);
      } finally {
        ocupado = false;
      }
    }

    async function tratar(msg) {
      if (msg === null || typeof msg !== 'object' || Array.isArray(msg)) {
        erro(null, ERRO.requisicaoInvalida, Array.isArray(msg) ? 'Lotes (batch) JSON-RPC não são aceitos pelo MCP desta revisão.' : 'Mensagem inválida.');
        return;
      }
      const temId = Object.hasOwn(msg, 'id') && msg.id !== null;
      if (msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
        // Resposta de cliente a uma requisição nossa (o servidor não faz nenhuma) ou lixo: só responde erro se houver id.
        if (temId && typeof msg.method !== 'string' && ('result' in msg || 'error' in msg)) return;
        erro(temId ? msg.id : null, ERRO.requisicaoInvalida, 'Requisição JSON-RPC 2.0 inválida.');
        return;
      }
      if (!temId) return; // notificações (initialized, cancelled...) nunca recebem resposta
      const id = msg.id;
      if (typeof id !== 'string' && typeof id !== 'number') {
        erro(null, ERRO.requisicaoInvalida, 'O id precisa ser texto ou número.');
        return;
      }
      const params = msg.params;
      if (params !== undefined && (params === null || typeof params !== 'object' || Array.isArray(params))) {
        erro(id, ERRO.parametrosInvalidos, 'Os parâmetros precisam ser um objeto.');
        return;
      }
      switch (msg.method) {
        case 'ping':
          enviar({ id, result: {} });
          return;
        case 'initialize': {
          const pedida = params?.protocolVersion;
          if (typeof pedida !== 'string') {
            erro(id, ERRO.parametrosInvalidos, 'Falta "protocolVersion" em initialize.', { suportadas: VERSOES_DO_PROTOCOLO });
            return;
          }
          recebeuInitialize = true;
          enviar({
            id,
            result: {
              protocolVersion: VERSOES_DO_PROTOCOLO.includes(pedida) ? pedida : VERSOES_DO_PROTOCOLO[0],
              capabilities: { tools: { listChanged: false } },
              serverInfo: { name: 'contraprova', title: 'Contraprova', version: versao, description: 'Verifica o trabalho de agentes de IA com evidência executada (nível consultivo local).' },
              instructions: INSTRUCOES,
            },
          });
          return;
        }
        case 'tools/list':
          if (!recebeuInitialize) {
            erro(id, ERRO.requisicaoInvalida, 'Servidor não inicializado: envie "initialize" primeiro.');
            return;
          }
          enviar({ id, result: { tools: FERRAMENTAS } });
          return;
        case 'tools/call': {
          if (!recebeuInitialize) {
            erro(id, ERRO.requisicaoInvalida, 'Servidor não inicializado: envie "initialize" primeiro.');
            return;
          }
          if (typeof params?.name !== 'string') {
            erro(id, ERRO.parametrosInvalidos, 'Falta "name" em tools/call.');
            return;
          }
          if (!FERRAMENTAS.some((f) => f.name === params.name)) {
            erro(id, ERRO.parametrosInvalidos, `Ferramenta desconhecida: ${params.name}`);
            return;
          }
          const args = params.arguments ?? {};
          if (args === null || typeof args !== 'object' || Array.isArray(args)) {
            erro(id, ERRO.parametrosInvalidos, '"arguments" precisa ser um objeto.');
            return;
          }
          enviar({ id, result: await chamarFerramenta(params.name, args) });
          return;
        }
        default:
          erro(id, ERRO.metodoInexistente, `Método não encontrado: ${msg.method}`);
      }
    }

    const rl = readline.createInterface({ input: io.stdin, crlfDelay: Infinity });
    rl.on('line', (linha) => {
      if (linha.trim() === '') return;
      let msg;
      try {
        msg = JSON.parse(linha);
      } catch {
        erro(null, ERRO.parse, 'JSON inválido.');
        return;
      }
      const p = tratar(msg).catch((e) => {
        log(`erro interno: ${e?.message ?? e}`);
        const id = msg && typeof msg === 'object' && !Array.isArray(msg) && Object.hasOwn(msg, 'id') ? msg.id : null;
        erro(id, ERRO.interno, 'Erro interno do servidor.');
      });
      pendentes.add(p);
      p.finally(() => pendentes.delete(p));
    });
    rl.on('close', async () => {
      await Promise.allSettled([...pendentes]);
      resolver(0);
    });
  });
}
