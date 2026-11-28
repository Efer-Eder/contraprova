import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DIRS_FORA_DO_INVENTARIO,
  DIRS_IGNORADOS,
  EXT_CODIGO,
  ehArquivoDeTeste,
  ehArquivoDeAmbiente,
  ehArquivoGerado,
  lerTexto,
  listarArquivos,
  mascararCodigo,
} from './util.js';
import { executar } from './executar.js';
import { trechoDeDefeitoInvalido } from './classificar.js';
import { PADROES } from './configuracao.js';

const REGRAS_COMUNS = [
  { re: /===/g, para: '!==' },
  { re: /!==/g, para: '===' },
  { re: /(?<![=!<>])==(?!=)/g, para: '!=' },
  { re: /(?<![!=])!=(?!=)/g, para: '==' },
  { re: / < /g, para: ' >= ' },
  { re: / > /g, para: ' <= ' },
  { re: / <= /g, para: ' > ' },
  { re: / >= /g, para: ' < ' },
  { re: / \+ /g, para: ' - ' },
  { re: / - /g, para: ' + ' },
];
const REGRAS_JS = [
  { re: /&&/g, para: '||' },
  { re: /\|\|/g, para: '&&' },
  { re: /\btrue\b/g, para: 'false' },
  { re: /\bfalse\b/g, para: 'true' },
];
const REGRAS_PY = [
  { re: /\band\b/g, para: 'or' },
  { re: /\bor\b/g, para: 'and' },
  { re: /\bTrue\b/g, para: 'False' },
  { re: /\bFalse\b/g, para: 'True' },
];

/** Candidatos de mutação em um texto de código. Só olha código, nunca comentário ou texto entre aspas. */
export function candidatosDoTexto(texto, python) {
  const mascarado = mascararCodigo(texto, python);
  const linhasOriginais = texto.split('\n');
  const linhasMascaradas = mascarado.split('\n');
  const regras = [...REGRAS_COMUNS, ...(python ? REGRAS_PY : REGRAS_JS)];
  const achados = [];
  linhasMascaradas.forEach((linha, idx) => {
    if (linha.trim() === '' || /^\s*(?:import|from)\b/.test(linha)) return;
    for (const regra of regras) {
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

function ehCodigoMutavel(rel) {
  if (!EXT_CODIGO.test(rel) || ehArquivoDeTeste(rel) || ehArquivoGerado(rel)) return false;
  const base = path.posix.basename(rel);
  if (/\.d\.ts$|\.min\.js$|\.bundle\.js$|\.config\.[cm]?[jt]s$|^conftest\.py$/.test(base)) return false;
  return true;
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

const NOTA_SEM_PONTOS = 'Os arquivos alterados em relação à base não têm pontos de mutação: a amostra vale para o projeto todo.';

// Pastas de código-fonte reconhecidas na raiz do projeto.
const PASTAS_DE_FONTE = ['src', 'lib', 'app'];
// Pastas de utilitários: só recebem defeitos se faltar onde mais escolher.
const PASTAS_DE_APOIO = new Set(['scripts', 'tools', 'bin']);

function pastaDeCima(rel) {
  const i = rel.indexOf('/');
  return i === -1 ? '.' : rel.slice(0, i);
}

/** Pacote Python com o nome do projeto: pasta na raiz com esse nome (hífen vira sublinhado) e um __init__.py. */
function pacotePython(dir) {
  const nome = path.basename(path.resolve(dir)).toLowerCase().replace(/[-.\s]+/g, '_');
  const alvo = fs.readdirSync(dir, { withFileTypes: true }).find((e) => e.isDirectory() && e.name.toLowerCase() === nome);
  return alvo && fs.existsSync(path.join(dir, alvo.name, '__init__.py')) ? alvo.name : null;
}

/**
 * Regra de escopo, registrada no relatório:
 * - "pastas-de-codigo-fonte": existe src/, lib/, app/ ou o pacote Python com o nome do projeto
 *   e há pontos de mutação nelas; os defeitos só caem nessas pastas.
 * - "projeto-inteiro": caso contrário, vale o projeto todo, mas scripts/, tools/ e bin/ só
 *   entram se faltar onde mais escolher.
 */
export function coletarCandidatos(dir, { arquivosAlterados = null } = {}) {
  const todos = new Map();
  for (const rel of listarArquivos(dir, DIRS_FORA_DO_INVENTARIO)) {
    if (!ehCodigoMutavel(rel)) continue;
    const texto = lerTexto(path.join(dir, rel));
    if (texto === null) continue;
    const lista = candidatosDoTexto(texto, rel.endsWith('.py'));
    if (lista.length > 0) todos.set(rel, lista);
  }
  let alteracaoSemPontos = false;
  if (arquivosAlterados) {
    const alterados = new Set(arquivosAlterados);
    const noAlterado = new Map([...todos].filter(([rel]) => alterados.has(rel)));
    if (noAlterado.size > 0) {
      return {
        porArquivo: noAlterado,
        prioritarios: noAlterado,
        escopo: {
          regra: 'arquivos-alterados',
          descricao: 'Defeitos só nos arquivos alterados em relação à base que têm pontos de mutação.',
          pastas: [...new Set([...noAlterado.keys()].map(pastaDeCima))].sort(),
          arquivos: [...noAlterado.keys()].sort(),
          arquivosAlterados: alterados.size,
        },
      };
    }
    alteracaoSemPontos = true;
  }
  const reconhecidas = [...PASTAS_DE_FONTE.filter((p) => fs.existsSync(path.join(dir, p)) && fs.statSync(path.join(dir, p)).isDirectory())];
  const pacote = pacotePython(dir);
  if (pacote && !reconhecidas.includes(pacote)) reconhecidas.push(pacote);
  const dentro = new Map([...todos].filter(([rel]) => reconhecidas.includes(pastaDeCima(rel))));
  if (dentro.size > 0) {
    const pastas = [...new Set([...dentro.keys()].map(pastaDeCima))].sort();
    return {
      porArquivo: dentro,
      prioritarios: dentro,
      escopo: {
        regra: 'pastas-de-codigo-fonte',
        descricao: 'Defeitos só em pastas de código-fonte reconhecidas (src, lib, app ou o pacote Python com o nome do projeto).',
        pastas,
        reconhecidas: [...reconhecidas].sort(),
        ignoradas: [...new Set([...todos.keys()].filter((r) => !dentro.has(r)).map(pastaDeCima))].sort(),
        ...(alteracaoSemPontos ? { observacao: NOTA_SEM_PONTOS } : {}),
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
          : 'Não há pasta de código-fonte reconhecida (src, lib, app ou pacote Python com o nome do projeto); vale o projeto todo, com scripts, tools e bin despriorizados.',
      pastas: [...new Set([...todos.keys()].map(pastaDeCima))].sort(),
      reconhecidas: [...reconhecidas].sort(),
      despriorizadas: [...new Set([...todos.keys()].filter(apoio).map(pastaDeCima))].sort(),
      ...(alteracaoSemPontos ? { observacao: NOTA_SEM_PONTOS } : {}),
    },
  };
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

function removerPasta(dir) {
  try {
    const nm = path.join(dir, 'projeto', 'node_modules');
    // Remove a ligação antes: nunca apagar recursivamente por cima do node_modules do projeto original.
    if (fs.lstatSync(nm, { throwIfNoEntry: false })?.isSymbolicLink()) fs.unlinkSync(nm);
  } catch {
    // segue para a remoção da pasta temporária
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
export function classificarExecucao(r, saidaDaBase, arquivo) {
  if (r.tempoEsgotado) return { resultado: 'tempo esgotado' };
  if (r.naoExecutavel || r.erroDeExecucao) return { resultado: 'erro' };
  if (r.codigo === 0) return { resultado: 'não detectado' };
  const trecho = trechoDeDefeitoInvalido(r.saida, saidaDaBase, arquivo);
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
  { comando, limite, tempoLimiteMs, registrar, progresso, ambiente, arquivosAlterados = null, execucaoPrincipalPassou = false },
) {
  const resultado = {
    executada: false,
    motivoInconclusivo: null,
    invalidaPor: null,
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
  const exec = (cwd, tempo) => executar(comando, { cwd, tempoLimiteMs: tempo, ambiente });

  const coleta = coletarCandidatos(dir, { arquivosAlterados });
  const porArquivo = coleta.porArquivo;
  resultado.escopo = coleta.escopo;
  resultado.candidatosEncontrados = [...porArquivo.values()].reduce((s, l) => s + l.length, 0);
  if (resultado.candidatosEncontrados === 0) {
    resultado.motivoInconclusivo = 'Nenhum ponto de mutação encontrado em arquivos de código que não sejam de teste.';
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
  const limpar = () => removerPasta(tmp);
  limpezas.add(limpar);
  resultado.diretorioTemporario = path.basename(tmp);
  try {
    const copia = path.join(tmp, 'projeto');
    const omitidos = copiarProjeto(dir, copia);
    resultado.arquivosDeAmbienteOmitidos = { total: omitidos.length, nomes: omitidos };
    const nmOriginal = path.join(dir, 'node_modules');
    if (fs.existsSync(nmOriginal)) {
      fs.symlinkSync(
        fs.realpathSync(nmOriginal),
        path.join(copia, 'node_modules'),
        process.platform === 'win32' ? 'junction' : 'dir',
      );
    }

    const base = await exec(copia, tempoLimiteMs);
    resultado.baseline = registrar('prova-base', base);
    if (!passou(base)) {
      resultado.motivoInconclusivo = execucaoPrincipalPassou ? MENSAGEM_REAGE_AO_AMBIENTE : MENSAGEM_BASE_NA_COPIA;
      return resultado;
    }

    const tempoPorMutante = Math.min(tempoLimiteMs, base.duracaoMs * 3 + 10000);
    const textosOriginais = new Map();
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
      rs = await exec(copia, tempoPorMutante);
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
        resultado: 'erro',
        execucao: null,
      };
      resultado.mutantes.push(m);
      if (mutado === null) continue;
      m.linhaMutada = mutado.split('\n')[c.linha - 1].replace(/\r$/, '').trim();
      try {
        fs.writeFileSync(real, mutado, 'utf8');
        const r = await exec(copia, tempoPorMutante);
        const reg = registrar(`mutante-${String(n).padStart(2, '0')}`, r);
        m.execucao = reg.id;
        const { resultado: veredito, motivoInvalido } = classificarExecucao(r, base.saida, c.arquivo);
        m.resultado = veredito;
        if (motivoInvalido) m.motivoInvalido = motivoInvalido;
      } finally {
        fs.writeFileSync(real, original, 'utf8');
      }
    }

    // A base de novo: se ela não passa mais, os resultados acima não são confiáveis.
    progresso?.('Conferindo a execução base de novo');
    const fim = await exec(copia, tempoLimiteMs);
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
