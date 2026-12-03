import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DIRS_FORA_DO_INVENTARIO,
  ehArquivoDeTeste,
  DIRS_IGNORADOS,
  ehArquivoDeAmbiente,
  ehArquivoGerado,
  lerTexto,
  listarArquivos,
} from './util.js';
import { executar, montarAmbiente } from './executar.js';
import { copiarParaConteiner } from './isolamento.js';
import { trechoDeDefeitoInvalido } from './classificar.js';
import { PADROES } from './configuracao.js';
import { ADAPTADORES, adaptadorDoArquivo, adaptadorPorId, mascarar } from './ecossistemas/index.js';

/**
 * Candidatos de mutação em um texto de código, com as regras e o léxico do adaptador.
 * Só olha código, nunca comentário ou texto entre aspas. Compatibilidade: o segundo argumento pode
 * ser a bandeira "python" (true escolhe o adaptador do Python, false o do Node.js).
 */
export function candidatosDoTexto(texto, alvo) {
  const adaptador = typeof alvo === 'object' && alvo !== null ? alvo : adaptadorPorId(alvo ? 'python' : 'node');
  const mascarado = mascarar(texto, adaptador.lexico);
  const linhasOriginais = texto.split('\n');
  const linhasMascaradas = mascarado.split('\n');
  const achados = [];
  linhasMascaradas.forEach((linha, idx) => {
    if (linha.trim() === '' || /^\s*(?:import|from)\b/.test(linha)) return;
    for (const regra of adaptador.mutacoes) {
      for (const m of linha.matchAll(regra.re)) {
        achados.push({
          linha: idx + 1,
          coluna: m.index,
          de: m[0],
          para: regra.para,
          original: linhasOriginais[idx].replace(/\r$/, ''),
        });
      }
    }
  });
  achados.sort((a, b) => a.linha - b.linha || a.coluna - b.coluna);
  return achados;
}

export function aplicarMutacao(texto, c) {
  const linhas = texto.split('\n');
  const linha = linhas[c.linha - 1];
  if (linha.slice(c.coluna, c.coluna + c.de.length) !== c.de) return null;
  linhas[c.linha - 1] = linha.slice(0, c.coluna) + c.para + linha.slice(c.coluna + c.de.length);
  return linhas.join('\n');
}

/** Arquivo de código-fonte de um adaptador que sabe mutar, que não é teste nem gerado nem de configuração. */
function ehCodigoMutavel(rel, adaptador) {
  if (!adaptador || adaptador.mutacoes.length === 0 || adaptador.ehArquivoDeTeste(rel) || ehArquivoGerado(rel)) return false;
  return !adaptador.excluirDaMutacao?.(rel);
}

/**
 * Seleção determinística: reparte o limite entre os arquivos em rodízio (ordem de caminho)
 * e, dentro de cada arquivo, escolhe pontos espalhados de ponta a ponta.
 */
export function selecionar(porArquivo, limite) {
  const arquivos = [...porArquivo.keys()].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
  const cota = new Map(arquivos.map((a) => [a, 0]));
  let restante = Math.min(limite, [...porArquivo.values()].reduce((s, l) => s + l.length, 0));
  while (restante > 0) {
    for (const a of arquivos) {
      if (restante > 0 && cota.get(a) < porArquivo.get(a).length) {
        cota.set(a, cota.get(a) + 1);
        restante -= 1;
      }
    }
  }
  const escolhidos = [];
  for (const arquivo of arquivos) {
    const lista = porArquivo.get(arquivo);
    const m = cota.get(arquivo);
    for (let i = 0; i < m; i += 1) escolhidos.push({ ...lista[Math.floor(((i + 0.5) * lista.length) / m)], arquivo });
  }
  return escolhidos;
}

const NOTA_SEM_ALTERACAO = 'Nenhum arquivo foi alterado em relação à base: não há alteração a provar, e a amostra vale para todo o código desta execução (o projeto, ou a unidade).';
const NOTA_SO_DE_TESTES = 'A alteração em relação à base só mexe em testes, sem código-fonte: a prova usa a amostra do projeto todo, para medir se a suíte (a nova inclusive) consegue falhar.';

/** Regras de escopo em que a alteração não tem o que provar: a prova não roda e a decisão é inconclusiva (falta de medição). */
export const REGRAS_SEM_PROVA_DA_ALTERACAO = new Set(['alteracao-sem-pontos', 'sem-codigo-alterado']);
/** Regras de escopo em que a prova está focada na alteração. */
export const REGRAS_DE_FOCO_NA_ALTERACAO = new Set(['linhas-alteradas', ...REGRAS_SEM_PROVA_DA_ALTERACAO]);

const SO_PONTUACAO = /^[\s{}()[\];,]*$/;

const dentroDe = (linha, intervalos) => intervalos === 'todas' || intervalos.some(([a, b]) => linha >= a && linha <= b);

/** A alteração mexeu em alguma linha de código (não em comentário, importação nem só em chaves e pontuação)? */
function temLinhaDeCodigoAlterada({ texto, adaptador }, intervalos) {
  const linhas = mascarar(texto, adaptador.lexico).split('\n');
  return linhas.some((l, i) => dentroDe(i + 1, intervalos) && !SO_PONTUACAO.test(l) && !/^\s*(?:import|from)\b/.test(l));
}

// Pastas de utilitários: só recebem defeitos se faltar onde mais escolher.
const PASTAS_DE_APOIO = new Set(['scripts', 'tools', 'bin']);

function pastaDeCima(rel) {
  const i = rel.indexOf('/');
  return i === -1 ? '.' : rel.slice(0, i);
}

/**
 * Regra de escopo, registrada no relatório:
 * - "pastas-de-codigo-fonte": o adaptador do arquivo reconhece pastas de código-fonte (por exemplo
 *   src/, lib/, app/ ou o pacote Python com o nome do projeto) e há pontos de mutação nelas; os
 *   defeitos só caem nessas pastas. O adaptador pode declarar "." (o projeto inteiro).
 * - "projeto-inteiro": caso contrário, vale o projeto todo, mas scripts/, tools/ e bin/ só
 *   entram se faltar onde mais escolher.
 */
export function coletarCandidatos(dir, { arquivosAlterados = null, linhasAlteradas = null, adaptadores = ADAPTADORES, unidade = null } = {}) {
  if (!unidade || unidade.caminho === '.') {
    return coletarNaPasta(dir, { arquivosAlterados, linhasAlteradas, adaptadores, excluir: unidade?.aninhadas ?? [], prefixo: '' });
  }
  // Unidade de monorepo: os candidatos são só os arquivos que a unidade possui (não os das unidades
  // aninhadas), as regras de escopo valem relativas à pasta dela e os caminhos devolvidos continuam
  // relativos à raiz do projeto (é por eles que a cópia da prova acha os arquivos).
  const prefixo = `${unidade.caminho}/`;
  const relativo = (lista) => lista.filter((a) => a.startsWith(prefixo)).map((a) => a.slice(prefixo.length));
  const linhasDaUnidade = linhasAlteradas ? Object.fromEntries(Object.entries(linhasAlteradas).filter(([a]) => a.startsWith(prefixo)).map(([a, v]) => [a.slice(prefixo.length), v])) : null;
  return coletarNaPasta(path.join(dir, ...unidade.caminho.split('/')), {
    arquivosAlterados: arquivosAlterados ? relativo(arquivosAlterados) : null,
    linhasAlteradas: linhasDaUnidade,
    adaptadores,
    excluir: relativo(unidade.aninhadas ?? []),
    prefixo,
  });
}

function coletarNaPasta(dir, { arquivosAlterados, linhasAlteradas, adaptadores, excluir, prefixo }) {
  const c = coletarRelativo(dir, { arquivosAlterados, linhasAlteradas, adaptadores, excluir });
  if (prefixo === '') return c;
  const com = (m) => new Map([...m].map(([rel, lista]) => [prefixo + rel, lista]));
  return {
    ...c,
    porArquivo: com(c.porArquivo),
    prioritarios: com(c.prioritarios),
    escopo: {
      ...c.escopo,
      ...Object.fromEntries(['arquivos', 'semCandidatoNasLinhas', 'alterados'].filter((k) => c.escopo[k]).map((k) => [k, c.escopo[k].map((a) => prefixo + a)])),
      unidade: prefixo.slice(0, -1),
    },
  };
}

function coletarRelativo(dir, { arquivosAlterados, linhasAlteradas, adaptadores, excluir }) {
  const todos = new Map();
  const mutaveis = new Map();
  const deUnidadeAninhada = (rel) => excluir.some((p) => rel.startsWith(`${p}/`));
  for (const rel of listarArquivos(dir, DIRS_FORA_DO_INVENTARIO)) {
    if (deUnidadeAninhada(rel)) continue;
    const adaptador = adaptadorDoArquivo(rel, adaptadores);
    if (!ehCodigoMutavel(rel, adaptador)) continue;
    const texto = lerTexto(path.join(dir, rel));
    if (texto === null) continue;
    mutaveis.set(rel, { texto, adaptador });
    const lista = candidatosDoTexto(texto, adaptador).map((c) => ({ ...c, ecossistema: adaptador.id }));
    if (lista.length > 0) todos.set(rel, lista);
  }
  let observacaoDaAlteracao = null;
  if (arquivosAlterados) {
    const foco = focarNaAlteracao({
      alterados: new Set(arquivosAlterados.filter((rel) => !deUnidadeAninhada(rel))),
      linhasAlteradas,
      todos,
      mutaveis,
      adaptadores,
    });
    if (foco.escopo) return foco;
    observacaoDaAlteracao = foco.observacao;
  }
  // Cada arquivo vale pelas pastas de código-fonte do adaptador dele; "." quer dizer o projeto inteiro.
  const pastasPorAdaptador = new Map(adaptadores.map((a) => [a.id, a.pastasDeFonte(dir)]));
  const reconhecidas = [...new Set([...pastasPorAdaptador.values()].flat())];
  const estaDentro = (rel) => {
    const pastas = pastasPorAdaptador.get(adaptadorDoArquivo(rel, adaptadores)?.id) ?? [];
    return pastas.includes('.') || pastas.includes(pastaDeCima(rel));
  };
  const dentro = new Map([...todos].filter(([rel]) => estaDentro(rel)));
  if (dentro.size > 0) {
    const pastas = [...new Set([...dentro.keys()].map(pastaDeCima))].sort();
    return {
      porArquivo: dentro,
      prioritarios: dentro,
      escopo: {
        regra: 'pastas-de-codigo-fonte',
        descricao: 'Defeitos só em pastas de código-fonte reconhecidas pelo adaptador de cada ecossistema (por exemplo src, lib, app ou o pacote Python com o nome do projeto).',
        pastas,
        reconhecidas: [...reconhecidas].sort(),
        ignoradas: [...new Set([...todos.keys()].filter((r) => !dentro.has(r)).map(pastaDeCima))].sort(),
        ...(observacaoDaAlteracao ? { observacao: observacaoDaAlteracao } : {}),
      },
    };
  }
  const apoio = (rel) => rel.split('/').slice(0, -1).some((p) => PASTAS_DE_APOIO.has(p));
  const prioritarios = new Map([...todos].filter(([rel]) => !apoio(rel)));
  return {
    porArquivo: todos,
    prioritarios,
    escopo: {
      regra: 'projeto-inteiro',
      descricao:
        reconhecidas.length > 0
          ? 'As pastas de código-fonte reconhecidas não têm pontos de mutação; vale o projeto todo, com scripts, tools e bin despriorizados.'
          : 'Não há pasta de código-fonte reconhecida pelos adaptadores (por exemplo src, lib, app ou pacote Python com o nome do projeto); vale o projeto todo, com scripts, tools e bin despriorizados.',
      pastas: [...new Set([...todos.keys()].map(pastaDeCima))].sort(),
      reconhecidas: [...reconhecidas].sort(),
      despriorizadas: [...new Set([...todos.keys()].filter(apoio).map(pastaDeCima))].sort(),
      ...(observacaoDaAlteracao ? { observacao: observacaoDaAlteracao } : {}),
    },
  };
}

/**
 * Foco na alteração: com base, os candidatos de mutação ficam restritos às linhas adicionadas ou modificadas.
 * Devolve { porArquivo, prioritarios, escopo } quando a prova tem onde cair (ou quando não há o que provar na
 * alteração: aí "porArquivo" vem vazio e o escopo explica), ou { observacao } quando vale a amostra do projeto.
 * Sem "linhasAlteradas" (quem chama só sabe os arquivos), valem todas as linhas dos arquivos alterados.
 */
function focarNaAlteracao({ alterados, linhasAlteradas, todos, mutaveis, adaptadores }) {
  if (alterados.size === 0) return { observacao: NOTA_SEM_ALTERACAO };
  const intervalosDe = (rel) => (linhasAlteradas ? (linhasAlteradas[rel] ?? []) : 'todas');
  const noFoco = new Map();
  const semCandidato = [];
  for (const rel of [...alterados].sort()) {
    const m = mutaveis.get(rel);
    if (!m) continue;
    const intervalos = intervalosDe(rel);
    const candidatos = (todos.get(rel) ?? []).filter((c) => dentroDe(c.linha, intervalos));
    if (candidatos.length > 0) noFoco.set(rel, candidatos);
    else if (temLinhaDeCodigoAlterada(m, intervalos)) semCandidato.push(rel);
  }
  const alteradosOrdenados = [...alterados].sort();
  if (noFoco.size > 0) {
    return {
      porArquivo: noFoco,
      prioritarios: noFoco,
      escopo: {
        regra: 'linhas-alteradas',
        descricao: 'Defeitos só nas linhas adicionadas ou modificadas em relação à base, nos arquivos alterados que têm pontos de mutação nelas.',
        pastas: [...new Set([...noFoco.keys()].map(pastaDeCima))].sort(),
        arquivos: [...noFoco.keys()].sort(),
        pontosNasLinhasAlteradas: [...noFoco.values()].reduce((n, l) => n + l.length, 0),
        semCandidatoNasLinhas: semCandidato,
        arquivosAlterados: alterados.size,
      },
    };
  }
  const semProva = (regra, motivo, descricao) => ({
    porArquivo: new Map(),
    prioritarios: new Map(),
    escopo: { regra, descricao, motivo, pastas: [], arquivos: [], semCandidatoNasLinhas: regra === 'alteracao-sem-pontos' ? semCandidato : [], alterados: alteradosOrdenados.slice(0, 50), arquivosAlterados: alterados.size },
  });
  if (semCandidato.length > 0) {
    return semProva(
      'alteracao-sem-pontos',
      `A alteração mexeu em código-fonte (${semCandidato.slice(0, 5).join(', ')}${semCandidato.length > 5 ? ` e mais ${semCandidato.length - 5}` : ''}), mas nenhuma linha alterada tem um ponto onde o motor sabe introduzir um defeito: a eficácia dos testes sobre a alteração não pôde ser medida. Isso é falta de medição, não falta de qualidade, e a amostra do projeto inteiro não substitui a prova da alteração.`,
      'A alteração tem código-fonte, mas nenhuma linha alterada tem ponto de mutação: não há onde provar.',
    );
  }
  if ([...alterados].some((rel) => ehArquivoDeTeste(rel, adaptadores))) return { observacao: NOTA_SO_DE_TESTES };
  return semProva(
    'sem-codigo-alterado',
    `A alteração em relação à base não tem código-fonte para provar (mudou só: ${alteradosOrdenados.slice(0, 5).join(', ')}${alteradosOrdenados.length > 5 ? ` e mais ${alteradosOrdenados.length - 5}` : ''}). Nenhuma prova de eficácia foi feita para ela, então não há evidência sobre a alteração. Isso é falta de medição, não falta de qualidade.`,
    'A alteração não tem código-fonte para provar (documentação, configuração ou código que o motor não sabe mutar).',
  );
}

/** Escolhe os defeitos: primeiro nos arquivos prioritários; só completa com os demais se faltar. */
export function selecionarNoEscopo({ porArquivo, prioritarios }, limite) {
  const escolhidos = selecionar(prioritarios, limite);
  if (escolhidos.length >= limite || prioritarios.size === porArquivo.size) return escolhidos;
  const resto = new Map([...porArquivo].filter(([rel]) => !prioritarios.has(rel)));
  return [...escolhidos, ...selecionar(resto, limite - escolhidos.length)];
}

/** Copia o projeto sem arquivos de ambiente (.env e .env.*); devolve o caminho relativo dos que ficaram de fora. */
function copiarProjeto(origem, destino) {
  const omitidos = [];
  fs.cpSync(origem, destino, {
    recursive: true,
    dereference: false,
    filter: (src) => {
      const base = path.basename(src);
      if (src !== origem && DIRS_IGNORADOS.has(base)) return false;
      if (src !== origem && ehArquivoDeAmbiente(base)) {
        try {
          if (fs.lstatSync(src).isFile()) {
            omitidos.push(path.relative(origem, src).split(path.sep).join('/'));
            return false;
          }
        } catch {
          return false;
        }
      }
      try {
        if (fs.lstatSync(src).isSymbolicLink()) return false;
      } catch {
        return false;
      }
      return true;
    },
  });
  return omitidos.sort();
}

function removerPasta(dir, ligacoes = []) {
  for (const ligacao of ligacoes) {
    try {
      // Remove a ligação antes: nunca apagar recursivamente por cima das dependências do projeto original.
      if (fs.lstatSync(ligacao, { throwIfNoEntry: false })?.isSymbolicLink()) fs.unlinkSync(ligacao);
    } catch {
      // segue para a remoção da pasta temporária
    }
  }
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

const limpezas = new Set();
let ganchosInstalados = false;
function instalarGanchos() {
  if (ganchosInstalados) return;
  ganchosInstalados = true;
  for (const sinal of ['SIGINT', 'SIGTERM']) {
    process.once(sinal, () => {
      for (const f of limpezas) {
        try {
          f();
        } catch {
          // melhor esforço
        }
      }
      process.exit(130);
    });
  }
}

const MENSAGEM_BASE_NA_COPIA =
  'Os testes não passaram na cópia intacta do projeto, então não dá para atribuir uma falha a um defeito introduzido.';
const MENSAGEM_REAGE_AO_AMBIENTE =
  `Os testes passaram no projeto original, mas não passaram na cópia intacta usada pela prova: a suíte reage ao ambiente da prova, não ao código (por exemplo, ao caminho da pasta, a arquivos que não foram copiados ou a estado de execuções anteriores). ${MENSAGEM_BASE_NA_COPIA}`;
const MENSAGEM_SENTINELA =
  'O defeito sentinela (a cópia sem nenhuma mudança, regravada pelo mesmo caminho dos defeitos) não passou nos testes: a suíte reage ao ambiente da prova, não ao código. Nenhum resultado de defeito é confiável.';
const MENSAGEM_BASE_NO_FIM =
  'A execução base não passou mais no fim da prova (instabilidade dos testes ou efeito colateral de uma execução anterior): os resultados dos defeitos não são confiáveis.';

const passou = (r) => !r.tempoEsgotado && !r.naoExecutavel && !r.erroDeExecucao && r.codigo === 0;

/**
 * Classifica a execução de um defeito introduzido. "detectado" só vale quando os testes falharam por
 * comportamento; falha por não conseguir carregar o código é "inválido" (veja classificar.js).
 */
export function classificarExecucao(r, saidaDaBase, arquivo, adaptadores = ADAPTADORES) {
  if (r.tempoEsgotado) return { resultado: 'tempo esgotado' };
  if (r.naoExecutavel || r.erroDeExecucao) return { resultado: 'erro' };
  if (r.codigo === 0) return { resultado: 'não detectado' };
  const trecho = trechoDeDefeitoInvalido(r.saida, saidaDaBase, arquivo, adaptadores);
  if (trecho) return { resultado: 'inválido', motivoInvalido: trecho };
  return { resultado: 'detectado' };
}

/**
 * Prova de eficácia: introduz defeitos simples, um por vez, numa CÓPIA do projeto
 * e vê se os testes falham. O projeto original nunca é alterado.
 * Ordem das execuções: base (cópia intacta), sentinela (cópia regravada sem mudança), um defeito por vez
 * e, no fim, a base de novo (se ela mudou de resultado, a prova é inválida).
 */
export async function provar(
  dir,
  { comando, limite, tempoLimiteMs, registrar, progresso, ambiente, arquivosAlterados = null, linhasAlteradas = null, execucaoPrincipalPassou = false, adaptadores = ADAPTADORES, unidade = null, isolamento = null, aoCopiar = null },
) {
  const resultado = {
    executada: false,
    motivoInconclusivo: null,
    invalidaPor: null,
    ecossistemas: adaptadores.map((a) => a.id),
    unidade: unidade?.caminho ?? null,
    candidatosEncontrados: 0,
    limiteSolicitado: limite,
    orcamento: null,
    baseline: null,
    sentinela: null,
    baseFinal: null,
    mutantes: [],
    escopo: null,
    arquivosDeAmbienteOmitidos: { total: 0, nomes: [] },
    diretorioTemporario: null,
    diretorioTemporarioRemovido: null,
  };
  // Com isolamento, cada execução (base, sentinela, defeitos e base final) roda no contêiner sobre a cópia temporária.
  let raizDaCopia = null;
  const exec = (cwd, tempo) =>
    executar(comando, { cwd, tempoLimiteMs: tempo, ambiente, ...(isolamento ? { isolamento: { ...isolamento, raiz: raizDaCopia } } : {}) });

  const coleta = coletarCandidatos(dir, { arquivosAlterados, linhasAlteradas, adaptadores, unidade });
  const porArquivo = coleta.porArquivo;
  resultado.escopo = coleta.escopo;
  resultado.candidatosEncontrados = [...porArquivo.values()].reduce((s, l) => s + l.length, 0);
  if (resultado.candidatosEncontrados === 0) {
    resultado.motivoInconclusivo = coleta.escopo.motivo ?? 'Nenhum ponto de mutação encontrado em arquivos de código que não sejam de teste.';
    return resultado;
  }
  const selecionados = selecionarNoEscopo(coleta, limite);
  resultado.orcamento = {
    solicitado: limite,
    padrao: PADROES.mutantes,
    candidatos: resultado.candidatosEncontrados,
    utilizados: selecionados.length,
    // Reduzido = menos defeitos do que o padrão usaria neste projeto. Se há menos pontos que o orçamento, usar todos não é redução.
    reduzido: selecionados.length < Math.min(PADROES.mutantes, resultado.candidatosEncontrados),
  };

  instalarGanchos();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'contraprova-'));
  const ligacoes = [];
  const limpar = () => removerPasta(tmp, ligacoes);
  limpezas.add(limpar);
  resultado.diretorioTemporario = path.basename(tmp);
  try {
    const copia = path.join(tmp, 'projeto');
    raizDaCopia = copia;
    let omitidos;
    if (isolamento) {
      // No contêiner, ligações para pastas da máquina não existem: as dependências vão como cópia (sem rede não há como instalá-las).
      const info = copiarParaConteiner(dir, copia);
      omitidos = info.omitidosDeAmbiente;
      aoCopiar?.(info);
    } else {
      omitidos = copiarProjeto(dir, copia);
    }
    resultado.arquivosDeAmbienteOmitidos = { total: omitidos.length, nomes: omitidos };
    // Cada adaptador pode ligar à cópia o que ela precisa do projeto original (por exemplo, as dependências).
    if (!isolamento) for (const a of adaptadores) ligacoes.push(...(a.prepararCopia?.(dir, copia) ?? []));
    // Unidade de monorepo: a cópia leva o projeto todo (a unidade pode depender da raiz), mas os testes rodam
    // na pasta da unidade, e as dependências que ela guarda na própria pasta também são ligadas.
    const ehUnidade = unidade && unidade.caminho !== '.';
    const cwdDaCopia = ehUnidade ? path.join(copia, ...unidade.caminho.split('/')) : copia;
    if (ehUnidade && !isolamento) {
      const origemDaUnidade = path.join(dir, ...unidade.caminho.split('/'));
      for (const a of adaptadores) ligacoes.push(...(a.prepararCopia?.(origemDaUnidade, cwdDaCopia) ?? []));
    }

    const base = await exec(cwdDaCopia, tempoLimiteMs);
    resultado.baseline = registrar('prova-base', base);
    if (!passou(base)) {
      resultado.motivoInconclusivo = execucaoPrincipalPassou ? MENSAGEM_REAGE_AO_AMBIENTE : MENSAGEM_BASE_NA_COPIA;
      return resultado;
    }

    const tempoPorMutante = Math.min(tempoLimiteMs, base.duracaoMs * 3 + 10000);
    const textosOriginais = new Map();
    const sintaxeConfiavel = new Map();
    const ambienteDaValidacao = montarAmbiente(ambiente).env;
    const raizReal = fs.realpathSync(copia);
    const caminhoReal = (arquivo) => {
      const real = fs.realpathSync(path.join(copia, ...arquivo.split('/')));
      if (!real.startsWith(raizReal + path.sep)) throw new Error('Alvo de mutação fora da cópia.');
      if (!textosOriginais.has(arquivo)) textosOriginais.set(arquivo, fs.readFileSync(real, 'utf8'));
      return real;
    };

    // Sentinela: o mesmo caminho dos defeitos (regravar um arquivo e rodar), mas sem mudar nada.
    progresso?.('Sentinela: regravando um arquivo sem mudar nada');
    const arquivoSentinela = selecionados[0].arquivo;
    const realSentinela = caminhoReal(arquivoSentinela);
    let rs;
    try {
      fs.writeFileSync(realSentinela, textosOriginais.get(arquivoSentinela), 'utf8');
      rs = await exec(cwdDaCopia, tempoPorMutante);
    } finally {
      fs.writeFileSync(realSentinela, textosOriginais.get(arquivoSentinela), 'utf8');
    }
    const regSentinela = registrar('sentinela', rs);
    resultado.sentinela = { execucao: regSentinela.id, passou: passou(rs) };
    if (!passou(rs)) {
      resultado.motivoInconclusivo = MENSAGEM_SENTINELA;
      return resultado;
    }
    resultado.executada = true;

    let n = 0;
    for (const c of selecionados) {
      n += 1;
      progresso?.(`Mutante ${n} de ${selecionados.length}: ${c.arquivo}:${c.linha}`);
      const real = caminhoReal(c.arquivo);
      const original = textosOriginais.get(c.arquivo);
      const mutado = aplicarMutacao(original, c);
      const m = {
        id: n,
        arquivo: c.arquivo,
        linha: c.linha,
        linhaOriginal: c.original.trim(),
        linhaMutada: null,
        troca: `${c.de.trim()} -> ${c.para.trim()}`,
        ecossistema: c.ecossistema,
        resultado: 'erro',
        execucao: null,
      };
      resultado.mutantes.push(m);
      if (mutado === null) continue;
      m.linhaMutada = mutado.split('\n')[c.linha - 1].replace(/\r$/, '').trim();
      try {
        // Validação barata de sintaxe, quando o adaptador sabe fazer: um defeito que nem compila é
        // inválido sem rodar a suíte. Só vale para arquivos que são válidos na versão original.
        const adaptador = adaptadorDoArquivo(c.arquivo, adaptadores);
        if (adaptador?.validarSintaxe && !sintaxeConfiavel.has(c.arquivo)) {
          sintaxeConfiavel.set(c.arquivo, adaptador.validarSintaxe(real, { env: ambienteDaValidacao })?.valido === true);
        }
        fs.writeFileSync(real, mutado, 'utf8');
        const sintaxe = sintaxeConfiavel.get(c.arquivo) ? adaptador.validarSintaxe(real, { env: ambienteDaValidacao }) : null;
        if (sintaxe && sintaxe.valido === false) {
          m.resultado = 'inválido';
          m.motivoInvalido = sintaxe.trecho;
          m.validadoPorSintaxe = true;
          continue;
        }
        const r = await exec(cwdDaCopia, tempoPorMutante);
        const reg = registrar(`mutante-${String(n).padStart(2, '0')}`, r);
        m.execucao = reg.id;
        const { resultado: veredito, motivoInvalido } = classificarExecucao(r, base.saida, c.arquivo, adaptadores);
        m.resultado = veredito;
        if (motivoInvalido) m.motivoInvalido = motivoInvalido;
      } finally {
        fs.writeFileSync(real, original, 'utf8');
      }
    }

    // A base de novo: se ela não passa mais, os resultados acima não são confiáveis.
    progresso?.('Conferindo a execução base de novo');
    const fim = await exec(cwdDaCopia, tempoLimiteMs);
    const regFim = registrar('prova-base-final', fim);
    resultado.baseFinal = { execucao: regFim.id, passou: passou(fim) };
    if (!passou(fim)) resultado.invalidaPor = MENSAGEM_BASE_NO_FIM;
    return resultado;
  } finally {
    limpezas.delete(limpar);
    try {
      limpar();
    } catch {
      // verificado abaixo
    }
    resultado.diretorioTemporarioRemovido = !fs.existsSync(tmp);
  }
}

const RESULTADOS_VALIDOS = new Set(['detectado', 'não detectado', 'tempo esgotado']);

/** Um defeito é válido quando o código chegou a rodar com ele (detectado, não detectado ou tempo esgotado). */
export function ehMutanteValido(m) {
  return RESULTADOS_VALIDOS.has(m.resultado);
}

export function resumirMutantes(mutantes) {
  const conta = (r) => mutantes.filter((m) => m.resultado === r).length;
  return {
    total: mutantes.length,
    validos: mutantes.filter(ehMutanteValido).length,
    detectados: conta('detectado'),
    tempoEsgotado: conta('tempo esgotado'),
    naoDetectados: conta('não detectado'),
    invalidos: conta('inválido'),
    erros: conta('erro'),
  };
}
