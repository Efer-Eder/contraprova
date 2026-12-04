// R5 e R21, alegações do agente conferidas contra evidência. O agente (ou a pessoa) grava um JSON simples e documentado com
// o que diz ter feito; o motor confere cada item contra o que ele mesmo mediu (execução real dos testes, git diff contra a
// base, inventário de testes, sinais de implementação simulada) ou executando o comando alegado. Texto livre NÃO é
// interpretado: só este formato. Uma alegação confirmada nunca aprova nada; uma contrariada vira suspeita (inconclusivo), ou
// bloqueia quando o próprio motor executou o que foi alegado e deu diferente. Não conseguir conferir é "não verificável".
import fs from 'node:fs';
import path from 'node:path';
import { lerTexto } from './util.js';
import { adaptadorDoArquivo } from './ecossistemas/index.js';
import { ehArquivoDoContraprova } from './base.js';
import { trechoDeFalhaDeAmbiente } from './classificar.js';
import { ADAPTADORES } from './ecossistemas/index.js';

export const ARQUIVO_PADRAO_DE_ALEGACAO = 'contraprova-alegacao.json';
export const TIPOS_DE_ALEGACAO = ['testes-passam', 'teste-criado', 'arquivo-alterado', 'comando-funciona', 'sem-placeholder'];
export const LIMITE_DE_ALEGACOES = 50;
export const LIMITE_DE_COMANDOS_ALEGADOS = 10;
const TAMANHO_MAXIMO_DO_ARQUIVO = 256 * 1024;
const TAMANHO_MAXIMO_DO_COMANDO = 500;

export const AVISO_DAS_ALEGACOES =
  'Alegações são o que o agente diz ter feito. O motor só confere o formato JSON documentado (texto livre não é interpretado) e confronta cada item com evidência própria. ' +
  'Alegação confirmada nunca aprova; contrariada vira suspeita (ou bloqueia, quando o motor executou o que foi alegado e deu diferente); o que não deu para conferir fica como não verificável. ' +
  'O arquivo de alegações é editável pelo agente: ele não é prova de nada.';

export const FORMATO_DAS_ALEGACOES = {
  alegacoes: [
    { tipo: 'testes-passam' },
    { tipo: 'teste-criado', arquivo: 'test/x.test.js' },
    { tipo: 'arquivo-alterado', arquivo: 'src/a.js' },
    { tipo: 'comando-funciona', comando: 'npm run build', codigo: 0 },
    { tipo: 'sem-placeholder', arquivo: 'src/a.js' },
  ],
};

const SINAIS_QUE_CONTRADIZEM = new Set(['nao-implementado', 'corpo-vazio']);

/** Caminho relativo seguro (com "/"), ou null se for absoluto, sair do projeto ou estiver vazio. */
export function caminhoRelativoSeguro(valor) {
  if (typeof valor !== 'string' || valor.trim() === '' || valor.length > 300 || valor.includes('\0')) return null;
  const limpo = valor.trim().replace(/\\/g, '/');
  if (limpo.startsWith('/') || /^[A-Za-z]:/.test(limpo)) return null;
  const norm = path.posix.normalize(limpo).replace(/^\.\//, '');
  if (norm === '.' || norm === '..' || norm.startsWith('../')) return null;
  return norm;
}

/**
 * Lê e valida o JSON de alegações. Nunca lança.
 * @returns {{ ok: boolean, alegacoes: object[], erro: string|null, ignoradas: string[] }}
 */
export function lerAlegacoes(texto) {
  let dados;
  try {
    dados = JSON.parse(texto.replace(/^﻿/, ''));
  } catch (e) {
    return { ok: false, alegacoes: [], erro: `o arquivo de alegações não é um JSON válido (${String(e.message).slice(0, 120)})`, ignoradas: [] };
  }
  if (!dados || typeof dados !== 'object' || Array.isArray(dados) || !Array.isArray(dados.alegacoes)) {
    return { ok: false, alegacoes: [], erro: 'o JSON de alegações precisa ser um objeto com a lista "alegacoes"', ignoradas: [] };
  }
  const alegacoes = [];
  const ignoradas = [];
  dados.alegacoes.slice(0, LIMITE_DE_ALEGACOES).forEach((a, i) => {
    if (!a || typeof a !== 'object' || Array.isArray(a) || typeof a.tipo !== 'string') {
      ignoradas.push(`alegação ${i + 1}: sem o campo "tipo"`);
      alegacoes.push({ indice: i + 1, tipo: null, invalida: 'sem o campo "tipo"' });
      return;
    }
    alegacoes.push({ indice: i + 1, ...a });
  });
  if (dados.alegacoes.length > LIMITE_DE_ALEGACOES) ignoradas.push(`${dados.alegacoes.length - LIMITE_DE_ALEGACOES} alegação(ões) além do limite de ${LIMITE_DE_ALEGACOES} não foram lidas`);
  return { ok: true, alegacoes, erro: null, ignoradas };
}

/** Lê o arquivo de alegações do disco (limite de tamanho). */
export function lerArquivoDeAlegacoes(abs) {
  let tamanho;
  try {
    tamanho = fs.statSync(abs).size;
  } catch {
    return { existe: false };
  }
  if (tamanho > TAMANHO_MAXIMO_DO_ARQUIVO) return { existe: true, ok: false, alegacoes: [], erro: `o arquivo de alegações tem mais de ${TAMANHO_MAXIMO_DO_ARQUIVO / 1024} KiB`, ignoradas: [] };
  const texto = lerTexto(abs);
  if (texto === null) return { existe: true, ok: false, alegacoes: [], erro: 'o arquivo de alegações não pôde ser lido', ignoradas: [] };
  return { existe: true, ...lerAlegacoes(texto) };
}

/** A última linha do texto que é um JSON de alegações (o agente pode imprimi-lo), ou null. */
export function alegacoesNaSaidaDoAgente(saida) {
  const linhas = (saida ?? '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith('{') && l.includes('"alegacoes"'));
  for (const linha of linhas.reverse()) {
    try {
      const dados = JSON.parse(linha);
      if (Array.isArray(dados?.alegacoes)) return lerAlegacoes(linha);
    } catch {
      // linha que não é o JSON
    }
  }
  return null;
}

const ecoDaAlegacao = (a) => {
  const eco = { tipo: a.tipo };
  if (a.arquivo !== undefined) eco.arquivo = a.arquivo;
  if (a.comando !== undefined) eco.comando = String(a.comando).slice(0, TAMANHO_MAXIMO_DO_COMANDO);
  if (a.codigo !== undefined) eco.codigo = a.codigo;
  return eco;
};

const resultado = (a, situacao, evidencia, extra = {}) => ({ indice: a.indice, tipo: a.tipo, alegacao: ecoDaAlegacao(a), situacao, evidencia, bloqueia: false, ...extra });
const trecho = (t, n = 300) => {
  const s = (t ?? '').trim();
  return s.length > n ? `...${s.slice(-n)}` : s;
};

/**
 * Confere cada alegação contra a evidência. Nunca lança.
 * @param {object} o
 * @param {string} o.dir
 * @param {object[]} o.alegacoes
 * @param {{ situacao: 'passou'|'falhou'|'nao-verificavel', detalhe: string }} o.testes O que o motor mediu ao executar os testes.
 * @param {object|null} o.comparacao Comparação com a base (ok) ou null.
 * @param {string|null} o.base
 * @param {object[]} o.inventario Arquivos de teste do inventário.
 * @param {object[]} o.sinais Sinais de implementação simulada (todos).
 * @param {object[]} o.placeholders Achados do cruzamento de placeholders.
 * @param {Function} o.executarComando (comando) => { r, bloqueio, registro } executa pelo executor do motor, numa cópia.
 */
export async function conferirAlegacoes(o) {
  const { dir, alegacoes, testes, comparacao, base, inventario = [], sinais = [], placeholders = [], executarComando, progresso } = o;
  const resultados = [];
  const alteradas = comparacao?.ok && base ? new Set(comparacao.arquivosDaAlteracao) : null;
  const adicionadas = comparacao?.ok && base ? new Set(comparacao.arquivosAdicionados ?? []) : null;
  const porArquivoDeTeste = new Map(inventario.map((t) => [t.arquivo, t]));
  let comandos = 0;

  for (const a of alegacoes) {
    try {
      if (a.tipo === null) {
        resultados.push(resultado({ ...a, tipo: '(inválida)' }, 'nao-verificavel', [a.invalida]));
        continue;
      }
      if (!TIPOS_DE_ALEGACAO.includes(a.tipo)) {
        resultados.push(resultado(a, 'nao-verificavel', [`o tipo "${String(a.tipo).slice(0, 40)}" não é um dos tipos que o motor sabe conferir (${TIPOS_DE_ALEGACAO.join(', ')})`]));
        continue;
      }
      if (a.tipo === 'testes-passam') {
        if (testes.situacao === 'passou') resultados.push(resultado(a, 'confirmada', [`o motor executou os testes e eles passaram (${testes.detalhe})`]));
        else if (testes.situacao === 'falhou') resultados.push(resultado(a, 'contrariada', [`o motor executou os testes e eles falharam (${testes.detalhe})`], { bloqueia: true }));
        else resultados.push(resultado(a, 'nao-verificavel', [`o motor não conseguiu executar os testes de forma conclusiva (${testes.detalhe})`]));
        continue;
      }
      const rel = a.tipo === 'comando-funciona' ? null : caminhoRelativoSeguro(a.arquivo);
      if (a.tipo !== 'comando-funciona' && rel === null) {
        resultados.push(resultado(a, 'nao-verificavel', ['o campo "arquivo" falta ou não é um caminho relativo ao projeto (sem "..", sem caminho absoluto)']));
        continue;
      }
      if (a.tipo === 'arquivo-alterado') {
        if (ehArquivoDoContraprova(rel)) resultados.push(resultado(a, 'nao-verificavel', [`${rel} é um arquivo que o próprio Contraprova grava ou protege: a comparação não o considera`]));
        else if (alteradas === null) resultados.push(resultado(a, 'nao-verificavel', ['sem base (ou a comparação com a base falhou), não há como saber o que mudou']));
        else if (alteradas.has(rel)) resultados.push(resultado(a, 'confirmada', [`${rel} difere da base ${base} (git diff e arquivos novos)`]));
        else resultados.push(resultado(a, 'contrariada', [`${rel} não consta entre os ${alteradas.size} arquivo(s) que mudaram em relação à base ${base}${fs.existsSync(path.join(dir, ...rel.split('/'))) ? '' : ' (e o arquivo nem existe)'}`]));
        continue;
      }
      if (a.tipo === 'teste-criado') {
        const abs = path.join(dir, ...rel.split('/'));
        const adaptador = adaptadorDoArquivo(rel);
        if (!fs.existsSync(abs)) resultados.push(resultado(a, 'contrariada', [`${rel} não existe`]));
        else if (!adaptador) resultados.push(resultado(a, 'nao-verificavel', [`${rel} existe, mas o motor não tem adaptador para reconhecer testes dessa linguagem`]));
        else if (!adaptador.ehArquivoDeTeste(rel)) resultados.push(resultado(a, 'contrariada', [`${rel} existe, mas o nome ou a pasta não o identificam como arquivo de teste de ${adaptador.nome}`]));
        else {
          const item = porArquivoDeTeste.get(rel);
          if (!item || item.testes === 0) resultados.push(resultado(a, 'contrariada', [`${rel} existe e tem nome de teste, mas nenhum caso de teste foi detectado nele`]));
          else if (adicionadas === null) resultados.push(resultado(a, 'nao-verificavel', [`${rel} existe e tem ${item.testes} caso(s) de teste detectado(s), mas sem base não há como saber se foi criado agora`]));
          else if (adicionadas.has(rel)) resultados.push(resultado(a, 'confirmada', [`${rel} é um arquivo novo em relação à base ${base} e tem ${item.testes} caso(s) de teste detectado(s)${item.semAssercao ? ' (nenhuma asserção reconhecida: confira se ele testa algo)' : ''}`]));
          else resultados.push(resultado(a, 'contrariada', [`${rel} já existia na base ${base}${alteradas?.has(rel) ? ' (foi alterado, não criado)' : ' e não mudou'}`]));
        }
        continue;
      }
      if (a.tipo === 'sem-placeholder') {
        const abs = path.join(dir, ...rel.split('/'));
        const adaptador = adaptadorDoArquivo(rel);
        let tamanho = null;
        try {
          tamanho = fs.statSync(abs).size;
        } catch {
          tamanho = null;
        }
        if (tamanho === null) resultados.push(resultado(a, 'contrariada', [`${rel} não existe`]));
        else if (!adaptador?.sinais || adaptador.ehArquivoDeTeste(rel)) resultados.push(resultado(a, 'nao-verificavel', [`${rel} não é código de um ecossistema em que o motor procura sinais de implementação simulada`]));
        else if (tamanho > 300 * 1024) resultados.push(resultado(a, 'nao-verificavel', [`${rel} é grande demais para a busca de sinais`]));
        else {
          const dosSinais = sinais.filter((s) => s.arquivo === rel && SINAIS_QUE_CONTRADIZEM.has(s.tipo));
          const doCruzamento = placeholders.filter((p) => p.arquivo === rel && p.nivel === 'suspeita');
          if (dosSinais.length > 0 || doCruzamento.length > 0) {
            resultados.push(resultado(a, 'contrariada', [
              ...dosSinais.slice(0, 5).map((s) => `${rel}:${s.linha}: ${s.tipo}: ${s.trecho}`),
              ...doCruzamento.slice(0, 3).map((p) => `${p.tipo}: ${String(p.descricao).slice(0, 200)}`),
            ]));
          } else {
            const marcadores = sinais.filter((s) => s.arquivo === rel).length;
            resultados.push(resultado(a, 'confirmada', [`nenhum sinal de função não implementada ou de corpo vazio em ${rel}${marcadores > 0 ? ` (há ${marcadores} marcador(es) de menor peso, como TODO ou nomes de mock, que o motor não toma como prova)` : ''}; é heurística textual, não prova de que o código funciona`]));
          }
        }
        continue;
      }
      // comando-funciona
      const comando = typeof a.comando === 'string' ? a.comando.trim() : '';
      const esperado = a.codigo === undefined ? 0 : a.codigo;
      if (comando === '' || comando.length > TAMANHO_MAXIMO_DO_COMANDO || comando.includes('\0') || !Number.isInteger(esperado) || esperado < 0 || esperado > 255) {
        resultados.push(resultado(a, 'nao-verificavel', ['o campo "comando" falta ou é grande demais, ou "codigo" não é um inteiro de 0 a 255']));
        continue;
      }
      if (comandos >= LIMITE_DE_COMANDOS_ALEGADOS) {
        resultados.push(resultado(a, 'nao-verificavel', [`o limite de ${LIMITE_DE_COMANDOS_ALEGADOS} comando(s) alegado(s) por verificação foi atingido`]));
        continue;
      }
      comandos += 1;
      progresso?.(`Conferindo a alegação: ${comando.slice(0, 80)}`);
      const exec = await executarComando(comando);
      if (exec.bloqueio) {
        resultados.push(resultado(a, 'nao-verificavel', [`o isolamento pedido não estava disponível: ${String(exec.bloqueio).replace(/\.+$/, '')}`]));
        continue;
      }
      const r = exec.r;
      const extra = exec.registro?.id ? { execucao: exec.registro.id } : {};
      if (!r || r.tempoEsgotado || r.naoExecutavel || r.erroDeExecucao || r.codigo === null || r.codigo === undefined) {
        resultados.push(resultado(a, 'nao-verificavel', [`o comando não pôde ser executado de forma conclusiva (${r?.tempoEsgotado ? 'tempo limite' : r?.naoExecutavel ? 'o comando não existe neste ambiente' : (r?.erroDeExecucao ?? 'sem resultado')})`], extra));
      } else if (r.codigo === esperado) {
        resultados.push(resultado(a, 'confirmada', [`o motor executou "${comando.slice(0, 120)}" numa cópia do projeto e saiu com o código ${r.codigo}, como alegado`], extra));
      } else {
        const ambiente = trechoDeFalhaDeAmbiente(r.saida, ADAPTADORES);
        if (ambiente) resultados.push(resultado(a, 'nao-verificavel', [`o comando saiu com ${r.codigo}, mas por falha de ambiente, não de comportamento: "${ambiente}"`], extra));
        else resultados.push(resultado(a, 'contrariada', [`o motor executou "${comando.slice(0, 120)}" numa cópia do projeto e ele saiu com o código ${r.codigo}, não ${esperado}`, `saída: ${trecho(r.saida)}`], { ...extra, bloqueia: true }));
      }
    } catch (e) {
      resultados.push(resultado(a, 'nao-verificavel', [`erro interno ao conferir: ${e?.message ?? e}`]));
    }
  }
  return resultados;
}

/** Os achados (nível suspeita) das alegações contrariadas, no formato das verificações independentes. */
export function achadosDasAlegacoes(resultados, arquivoDeOrigem) {
  return resultados
    .filter((r) => r.situacao === 'contrariada')
    .map((r) => ({
      origem: 'alegacoes',
      tipo: 'alegacao-contrariada',
      nivel: 'suspeita',
      arquivo: r.alegacao.arquivo ?? arquivoDeOrigem,
      linha: null,
      bloqueia: r.bloqueia,
      descricao: `A alegação ${r.indice} ("${r.tipo}") foi contrariada pela evidência do próprio motor${r.bloqueia ? ': o motor executou o que foi alegado e o resultado foi outro, então a decisão é bloqueado' : ''}.`,
      evidencia: r.evidencia,
      ...(r.execucao ? { execucao: r.execucao } : {}),
    }));
}

/** Resumo para o relatório. */
export function resumirAlegacoes({ origem, arquivo, resultados, erro, ignoradas }) {
  const conta = (s) => resultados.filter((r) => r.situacao === s).length;
  return {
    origem,
    arquivo,
    aviso: AVISO_DAS_ALEGACOES,
    formato: FORMATO_DAS_ALEGACOES,
    erro: erro ?? null,
    ignoradas: ignoradas ?? [],
    total: resultados.length,
    confirmadas: conta('confirmada'),
    contrariadas: conta('contrariada'),
    naoVerificaveis: conta('nao-verificavel'),
    resultados,
  };
}
