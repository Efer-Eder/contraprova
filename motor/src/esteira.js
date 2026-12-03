import path from 'node:path';
import { lerTexto } from './util.js';
import { git } from './git.js';
import { ADAPTADORES } from './ecossistemas/index.js';

export const AVISO_DE_AUTORIDADE =
  'O motor não inspecionou as regras de proteção do repositório (branch protegida, checks obrigatórios, ' +
  'quem pode contornar). Por isso o nível máximo que ele consegue afirmar daqui é "consultivo". ' +
  'O modo protegido não é afirmado.';

/** As cinco classes de um achado da esteira e o que cada uma faz com a decisão. */
export const CLASSES_DA_ESTEIRA = {
  comprovado: 'o efeito está escrito no arquivo (por exemplo, o job de teste tolera falha). Introduzido pela alteração: bloqueia. Já existia na base, ou a base não é conhecida: inconclusivo.',
  suspeito: 'pode afrouxar a esteira, mas depende de contexto que o motor não lê. Deixa a decisão inconclusiva.',
  informativo: 'fato sobre a esteira que não afrouxa nada por si só. Não muda a decisão.',
  legitimo: 'padrão conhecido e seguro, reconhecido por critério escrito no código. Não muda a decisão.',
  inconclusivo: 'o motor não conseguiu ler (âncoras e referências de YAML, workflow reutilizável de outro repositório, estrutura que não reconhece). Deixa a decisão inconclusiva.',
};

/** Critérios que fazem um achado ser "legítimo" ou "informativo". Ficam à vista no relatório e na documentação. */
export const CRITERIOS_DE_LEGITIMIDADE = [
  'continue-on-error: true num job ou passo que NÃO executa o comando de teste, e cujo nome ou comandos são de lint, formatação, cobertura, documentação, auditoria, publicação ou de uma ação publicada (sem comando próprio): legítimo, porque a falha dele não esconde falha de teste.',
  'continue-on-error com expressão da matriz (${{ matrix.chave }}) num job com perna marcada (chave: true numa entrada da matriz) e sem lista só de verdadeiros: legítimo, porque só as pernas marcadas toleram falha. O motor não confere se as pernas marcadas são mesmo experimentais.',
  '"|| true" num comando que não é o de teste e cuja ferramenta é de limpeza, busca ou apoio (rm, grep, git, curl, docker, eslint e semelhantes): informativo.',
  '"if: false" num job ou passo que não executa o comando de teste: informativo (está desligado, mas não é o teste).',
  'Ausência de workflow, de gatilho pull_request ou de workflow que rode testes, quando nada disso foi tirado pela alteração: informativo (é um fato do projeto, não uma regressão).',
  'Qualquer coisa que não encaixe em um desses critérios, num bloco que parece de teste ou que tem comandos desconhecidos: suspeito, nunca legítimo.',
];

const RE_PULL_REQUEST = /(?<![\w-])pull_request(?![\w-])/;
const RE_CONTINUE = /^\s*(?:-\s*)?continue-on-error\s*:\s*(.*?)\s*(?:#.*)?$/i;
const RE_IF = /^\s*(?:-\s*)?if\s*:\s*(.*?)\s*(?:#.*)?$/i;
const RE_IF_FALSE = /^['"]?\s*(?:false|\$\{\{\s*false\s*\}\})\s*['"]?$/i;
const RE_TOLERA_FALHA = /\|\|\s*(?:true|exit\s+0)\b/;
const RE_ANCORA = /^\s*(?:-\s+)?(?:[^\s#][^:#]*:\s+)?&[A-Za-z_][\w-]*(?:\s|$)/;
const RE_REFERENCIA = /(?:<<\s*:|:|-)\s+\*[A-Za-z_][\w-]*\s*(?:#.*)?$/;
const RE_TESTE_FORTE = /\b(?:tests?|testes?|specs?|jest|vitest|mocha|pytest|unittest|e2e|integration|integracao|integração)\b/i;
const RE_TESTE_FRACO = /\b(?:check|verify|validate|ci)\b/i;
const RE_BENIGNO =
  /\b(?:lint|linter|eslint|prettier|format|formatting|stylelint|markdownlint|spell|spelling|typos?|docs?|documentation|audit|coverage|codecov|coveralls|upload|artifacts?|notify|slack|benchmarks?|bench|experimental|nightly|canary|beta|preview|deploy|release|publish|scorecard|sbom|cache|licen[cs]es?|links?|secrets?|gitleaks|codeql|dependabot|labeler|stale|comment)\b/i;
const FERRAMENTAS_DE_APOIO = new Set([
  'rm', 'mkdir', 'echo', 'cat', 'kill', 'pkill', 'killall', 'docker', 'podman', 'grep', 'egrep', 'which', 'ls', 'cp', 'mv', 'touch', 'sleep', 'git', 'curl', 'wget',
  'chmod', 'find', 'xargs', 'apt', 'apt-get', 'brew', 'pip', 'pip3', 'eslint', 'prettier', 'markdownlint', 'ruff', 'flake8', 'black', 'mypy', 'gofmt', 'rustup', 'export', 'source',
  'set', 'cd', 'diff', 'sudo', 'tee', 'head', 'tail', 'wc', 'sort', 'sed', 'awk', 'tr', 'cut', 'uniq', 'true', 'false', 'test', '[',
]);

const indentar = (l) => l.length - l.trimStart().length;
const vazia = (l) => l.trim() === '';

// As fichas de cada ecossistema (campo fichasDeTeste do adaptador) valem para todos os adaptadores
// registrados, não só os reconhecidos: um workflow pode rodar testes de outra linguagem.
function fichasDeTeste(comando, investigacao) {
  const fichas = ADAPTADORES.flatMap((a) => a.fichasDeTeste(null));
  fichas.push(...(investigacao?.fichasDeTeste ?? []).map((f) => f.toLowerCase()));
  if (comando) fichas.push(comando.toLowerCase());
  return [...new Set(fichas)];
}

/** Devolve a função que diz se uma linha de workflow executa o comando de teste do projeto. */
export function criarDetectorDeTeste(investigacao) {
  const fichas = fichasDeTeste(investigacao?.comandoDeTeste?.comando ?? null, investigacao);
  return (linha) => {
    const l = linha.toLowerCase();
    return fichas.some((f) => l.includes(f));
  };
}

/** Marca as linhas que são conteúdo de um texto em bloco do YAML (run: |, script: > e semelhantes). */
function marcarBlocos(linhas) {
  const emBloco = new Array(linhas.length).fill(false);
  for (let i = 0; i < linhas.length; i += 1) {
    const l = linhas[i];
    if (!/:\s*[|>][+-]?\d*\s*(?:#.*)?$/.test(l)) continue;
    const base = indentar(l);
    for (let j = i + 1; j < linhas.length; j += 1) {
      if (!vazia(linhas[j]) && indentar(linhas[j]) <= base) break;
      emBloco[j] = true;
    }
  }
  return emBloco;
}

function valorDaChave(linha, chave) {
  const m = new RegExp(`^\\s*(?:-\\s+)?${chave}\\s*:\\s*(.*?)\\s*(?:#.*)?$`).exec(linha);
  if (!m) return null;
  return m[1].replace(/^(['"])(.*)\1$/, '$2');
}

/** Lê jobs e passos pela indentação, sem interpretar YAML. Devolve { legivel, jobs }. */
function lerEstrutura(linhas, emBloco) {
  const iJobs = linhas.findIndex((l, i) => !emBloco[i] && /^jobs\s*:\s*(?:#.*)?$/.test(l));
  const jobsEmLinha = linhas.some((l, i) => !emBloco[i] && /^jobs\s*:/.test(l) && !/^jobs\s*:\s*(?:#.*)?$/.test(l));
  if (iJobs < 0) return { legivel: !jobsEmLinha, jobs: [] };
  const jobs = [];
  let jIndent = null;
  let atual = null;
  let fimDaRegiao = linhas.length - 1;
  for (let i = iJobs + 1; i < linhas.length; i += 1) {
    const l = linhas[i];
    if (vazia(l)) continue;
    const ind = indentar(l);
    if (ind === 0) {
      fimDaRegiao = i - 1;
      break;
    }
    if (jIndent === null) jIndent = ind;
    if (ind === jIndent && !emBloco[i]) {
      const m = /^\s*(?:"([^"]+)"|'([^']+)'|([^\s:#'"]+))\s*:/.exec(l);
      if (m) {
        if (atual) atual.fim = i - 1;
        atual = { id: m[1] ?? m[2] ?? m[3], ini: i, fim: null, indent: jIndent, jc: null, nome: null, usa: null, usaLinha: null, passos: [] };
        jobs.push(atual);
      }
    }
  }
  if (atual) atual.fim = fimDaRegiao;
  for (const job of jobs) {
    for (let i = job.ini + 1; i <= job.fim; i += 1) {
      if (vazia(linhas[i])) continue;
      if (indentar(linhas[i]) > job.indent) {
        job.jc = indentar(linhas[i]);
        break;
      }
    }
    if (job.jc === null) continue;
    let iSteps = -1;
    for (let i = job.ini + 1; i <= job.fim; i += 1) {
      const l = linhas[i];
      if (vazia(l) || emBloco[i] || indentar(l) !== job.jc) continue;
      const nome = valorDaChave(l, 'name');
      if (nome !== null && job.nome === null) job.nome = nome;
      const usa = valorDaChave(l, 'uses');
      if (usa !== null) {
        job.usa = usa;
        job.usaLinha = i;
      }
      if (iSteps < 0 && /^\s*steps\s*:\s*(?:#.*)?$/.test(l)) iSteps = i;
    }
    if (iSteps < 0) continue;
    let s0 = null;
    let atualP = null;
    let ultimo = iSteps;
    for (let i = iSteps + 1; i <= job.fim; i += 1) {
      const l = linhas[i];
      if (vazia(l)) continue;
      if (indentar(l) <= job.jc) break;
      ultimo = i;
      if (/^\s*-(?:\s|$)/.test(l)) {
        if (s0 === null) s0 = indentar(l);
        if (indentar(l) === s0) {
          const kc = s0 + 1 + (l.slice(s0 + 1).length - l.slice(s0 + 1).trimStart().length);
          atualP = { ini: i, fim: i, kc, nome: null, usa: null, temRun: false };
          job.passos.push(atualP);
        }
      }
    }
    job.passos.forEach((p, k) => {
      p.fim = k + 1 < job.passos.length ? job.passos[k + 1].ini - 1 : ultimo;
      for (let i = p.ini; i <= p.fim; i += 1) {
        const l = linhas[i];
        if (vazia(l) || emBloco[i]) continue;
        const t = l.trimStart().replace(/^-\s+/, '');
        const col = i === p.ini ? p.kc : indentar(l);
        if (col !== p.kc) continue;
        const n = /^name\s*:\s*(.*?)\s*(?:#.*)?$/.exec(t);
        if (n && p.nome === null) p.nome = n[1].replace(/^(['"])(.*)\1$/, '$2');
        const u = /^uses\s*:\s*(.*?)\s*(?:#.*)?$/.exec(t);
        if (u) p.usa = u[1].replace(/^(['"])(.*)\1$/, '$2');
        if (/^run\s*:/.test(t)) p.temRun = true;
      }
    });
  }
  return { legivel: true, jobs };
}

function ehComandoDeApoio(cmd) {
  const primeira = /^\s*(?:sudo\s+)?([\w./-]+|\[)/.exec(cmd)?.[1] ?? '';
  return RE_BENIGNO.test(cmd) || FERRAMENTAS_DE_APOIO.has(path.posix.basename(primeira));
}

/**
 * Classifica o conteúdo de um job ou passo: "teste" (executa o comando de teste), "parece-teste" (pelo nome ou por um comando
 * com cara de teste), "benigno" (lint, cobertura, documentação, apoio), "sem-comando" (só ações publicadas) ou "desconhecido".
 */
function tipoDoBloco({ rotulo, linhas, comandos, passos, ehLinhaDeTeste }) {
  const conteudo = linhas.filter((l) => !vazia(l));
  if (conteudo.some(ehLinhaDeTeste)) return 'teste';
  const rotuloBenigno = RE_BENIGNO.test(rotulo);
  if (RE_TESTE_FORTE.test(rotulo) || (!rotuloBenigno && RE_TESTE_FRACO.test(rotulo))) return 'parece-teste';
  const subcomandos = comandos.flatMap((c) => c.split(/&&|\|\||;/));
  if (subcomandos.some((c) => RE_TESTE_FORTE.test(c) && !ehComandoDeApoio(c))) return 'parece-teste';
  if (rotuloBenigno || subcomandos.some((c) => RE_BENIGNO.test(c))) return 'benigno';
  const temRun = passos.some((p) => p.temRun) || comandos.length > 0;
  const usaLocal = conteudo.some((l) => /^\s*(?:-\s+)?uses\s*:\s*['"]?(?:\.|docker:)/.test(l));
  if (!temRun && !usaLocal && conteudo.some((l) => /^\s*(?:-\s+)?uses\s*:/.test(l))) return 'sem-comando';
  return 'desconhecido';
}

/** O último comando antes do "||", sem o "run:", o "$(" e as atribuições de variável. */
function ultimoComando(linha) {
  let l = linha.split(/\|\|/)[0];
  l = l.replace(/^\s*(?:-\s+)?run\s*:\s*/, '').replace(/^\s*-\s+/, '');
  const partes = l.split(/&&|;|\|/);
  let ultimo = (partes[partes.length - 1] ?? '').trim();
  ultimo = ultimo.replace(/^[\w.]+=\$\(\s*/, '').replace(/^\$\(\s*/, '').replace(/^[\w.]+=\S*\s+/, '');
  return ultimo;
}

function normalizar(texto) {
  return texto.trim().replace(/\s+/g, ' ');
}

/** Análise de um arquivo de workflow, só a partir do texto. É pura: serve para a versão atual e para a da base. */
export function analisarWorkflow(texto, rel, ehLinhaDeTeste) {
  const linhas = texto.split(/\r?\n/);
  const semC = linhas.map((l) => (/^\s*#/.test(l) ? '' : l));
  const emBloco = marcarBlocos(semC);
  const est = lerEstrutura(semC, emBloco);
  const achados = [];
  const rodaTeste = semC.some(ehLinhaDeTeste);
  const temPr = semC.some((l) => RE_PULL_REQUEST.test(l));
  const add = (a) => achados.push({ gravidade: 'aviso', arquivo: rel, linha: null, ...a });

  const jobDe = (i) => est.jobs.find((j) => i >= j.ini && i <= j.fim) ?? null;
  const passoDe = (job, i) => job?.passos.find((p) => i >= p.ini && i <= p.fim) ?? null;
  const nivelDe = (i) => {
    const job = jobDe(i);
    if (!job) return { nivel: 'fora', job: null, passo: null };
    const passo = passoDe(job, i);
    const col = passo && i === passo.ini ? passo.kc : indentar(semC[i]);
    if (passo && col === passo.kc) return { nivel: 'passo', job, passo };
    if (!passo && col === job.jc) return { nivel: 'job', job, passo: null };
    return { nivel: 'outro', job, passo };
  };
  const comandosEm = (ini, fim) => {
    const cmds = [];
    for (let i = ini; i <= fim; i += 1) {
      const m = /^\s*(?:-\s+)?run\s*:\s*([^|>\s].*)$/.exec(semC[i]);
      if (!emBloco[i] && m) cmds.push(m[1]);
      else if (emBloco[i] && !vazia(semC[i])) cmds.push(semC[i]);
    }
    return cmds;
  };
  const blocoDe = ({ nivel, job, passo }) => {
    if (nivel === 'passo') {
      return { rotulo: `${passo.nome ?? ''}`, linhas: semC.slice(passo.ini, passo.fim + 1), comandos: comandosEm(passo.ini, passo.fim), passos: [passo] };
    }
    return { rotulo: `${job.id} ${job.nome ?? ''}`, linhas: semC.slice(job.ini, job.fim + 1), comandos: comandosEm(job.ini, job.fim), passos: job.passos };
  };
  const tipoNoLocal = (ctx) => tipoDoBloco({ ...blocoDe(ctx), ehLinhaDeTeste });
  const onde = (ctx) => (ctx.nivel === 'passo' ? `no passo${ctx.passo.nome ? ` "${ctx.passo.nome}"` : ''} do job ${ctx.job.id}` : `no job ${ctx.job.id}`);

  const ehMatrizMarcada = (job, chave) => {
    const corpo = semC.slice(job.ini, job.fim + 1);
    const marcada = corpo.some((l) => new RegExp(`^\\s*(?:-\\s+)?${chave}\\s*:\\s*true\\s*(?:#.*)?$`, 'i').test(l));
    const soVerdadeiros = corpo.some((l) => new RegExp(`^\\s*${chave}\\s*:\\s*\\[\\s*true\\s*(?:,\\s*true\\s*)*\\]`, 'i').test(l));
    return marcada && !soVerdadeiros;
  };

  if (!est.legivel) {
    add({ id: 'yaml-nao-lido', classe: 'inconclusivo', mensagem: 'A estrutura de jobs não está no formato em bloco que o motor lê (por exemplo, "jobs:" em linha única): o conteúdo não foi analisado.', motivoDaClasse: 'estrutura não reconhecida' });
  }
  const comAncora = semC.findIndex((l, i) => !emBloco[i] && (RE_ANCORA.test(l) || RE_REFERENCIA.test(l)));
  if (comAncora >= 0) {
    add({
      id: 'yaml-nao-lido',
      classe: 'inconclusivo',
      linha: comAncora + 1,
      mensagem: 'O arquivo usa âncoras ou referências de YAML (&nome, *nome, <<:): o motor não as resolve, então o que cada job realmente executa não foi lido.',
      evidencia: linhas[comAncora].trim(),
      motivoDaClasse: 'âncoras e referências de YAML não são resolvidas',
    });
  }
  for (const job of est.jobs) {
    if (job.usa === null) continue;
    const remoto = !job.usa.startsWith('./');
    add({
      id: 'workflow-reutilizavel',
      classe: remoto ? 'inconclusivo' : 'informativo',
      linha: job.ini + 1,
      job: job.id,
      mensagem: remoto
        ? `O job ${job.id} chama um workflow reutilizável de outro repositório (${job.usa}): o que ele executa não foi lido.`
        : `O job ${job.id} chama um workflow reutilizável do próprio repositório (${job.usa}): o motor lê o arquivo dele à parte.`,
      evidencia: linhas[job.usaLinha]?.trim() ?? job.usa,
      motivoDaClasse: remoto ? 'o conteúdo está em outro repositório' : 'o conteúdo está num arquivo do próprio repositório',
    });
  }

  semC.forEach((linha, i) => {
    const estrutural = !emBloco[i];
    const evidencia = linhas[i].trim();
    const ctx = nivelDe(i);
    if (estrutural) {
      const c = RE_CONTINUE.exec(linha);
      const valor = c ? c[1].replace(/^(['"])(.*)\1$/, '$2') : null;
      if (valor !== null && /^true$/i.test(valor)) {
        const base = { id: 'continue-on-error', linha: i + 1, evidencia, job: ctx.job?.id ?? null };
        if (ctx.nivel === 'fora' || ctx.nivel === 'outro') {
          add({ ...base, classe: 'suspeito', mensagem: 'continue-on-error: true numa posição que o motor não reconhece como job ou passo.', motivoDaClasse: 'posição não reconhecida' });
        } else if (ctx.job.usa !== null && ctx.nivel === 'job') {
          add({ ...base, classe: 'inconclusivo', mensagem: `continue-on-error: true no job ${ctx.job.id}, que chama um workflow reutilizável: não dá para saber o que ele tolera.`, motivoDaClasse: 'workflow reutilizável' });
        } else {
          const tipo = tipoNoLocal(ctx);
          const quem = onde(ctx);
          if (tipo === 'teste') {
            add({ ...base, classe: 'comprovado', mensagem: `continue-on-error: true ${quem}, que executa o comando de teste: uma falha dos testes não derruba a esteira.`, motivoDaClasse: 'o job ou passo executa o comando de teste e tolera falha, escrito no arquivo' });
          } else if (tipo === 'benigno' || tipo === 'sem-comando') {
            add({ ...base, classe: 'legitimo', mensagem: `continue-on-error: true ${quem}, que não executa o comando de teste (${tipo === 'benigno' ? 'lint, cobertura, documentação ou apoio' : 'só ações publicadas'}).`, motivoDaClasse: 'não executa o comando de teste; a falha dele não esconde falha de teste' });
          } else {
            add({ ...base, classe: 'suspeito', mensagem: `continue-on-error: true ${quem}, que ${tipo === 'parece-teste' ? 'parece executar testes (pelo nome), embora o comando de teste não tenha sido reconhecido nele' : 'tem comandos que o motor não reconhece: pode estar executando testes por script'}.`, motivoDaClasse: 'o motor não consegue provar o que o job ou passo executa' });
          }
        }
      } else if (valor !== null && /^\$\{\{.*\}\}$/.test(valor)) {
        const m = /^\$\{\{\s*matrix\.([\w-]+)(?:\s*==\s*(?:true|'true'))?\s*\}\}$/.exec(valor);
        const base = { id: 'continue-on-error', linha: i + 1, evidencia, job: ctx.job?.id ?? null };
        if (ctx.nivel === 'job' && m && ehMatrizMarcada(ctx.job, m[1])) {
          add({ ...base, classe: 'legitimo', mensagem: `continue-on-error depende da matriz (matrix.${m[1]}) e há entrada marcada: só as pernas marcadas toleram falha.`, motivoDaClasse: 'perna experimental marcada na matriz' });
        } else if ((ctx.nivel === 'job' || ctx.nivel === 'passo') && ['benigno', 'sem-comando'].includes(tipoNoLocal(ctx))) {
          add({ ...base, classe: 'legitimo', mensagem: 'continue-on-error por expressão em job ou passo que não executa o comando de teste.', motivoDaClasse: 'não executa o comando de teste' });
        } else {
          add({ ...base, classe: 'inconclusivo', mensagem: `continue-on-error com a expressão ${valor}: o motor não avalia expressões, então não sabe se a falha é tolerada.`, motivoDaClasse: 'expressão não avaliada' });
        }
      }
      const f = RE_IF.exec(linha);
      if (f && RE_IF_FALSE.test(f[1]) && ctx.job) {
        const tipo = tipoNoLocal(ctx);
        const quem = onde(ctx);
        const base = { id: 'if-false', linha: i + 1, evidencia, job: ctx.job.id };
        if (tipo === 'teste') {
          add({ ...base, classe: 'comprovado', mensagem: `Condição "if: false" ${quem}, que executa o comando de teste: ele nunca executa.`, motivoDaClasse: 'o job ou passo de teste nunca executa, escrito no arquivo' });
        } else if (tipo === 'benigno' || tipo === 'sem-comando') {
          add({ ...base, classe: 'informativo', mensagem: `Condição "if: false" ${quem}: está desligado, mas não executa o comando de teste.`, motivoDaClasse: 'desligado, mas não é o teste' });
        } else {
          add({ ...base, classe: 'suspeito', mensagem: `Condição "if: false" ${quem}, que pode executar testes: o motor não consegue provar que não.`, motivoDaClasse: 'o motor não consegue provar o que o job ou passo executa' });
        }
      } else if (f && RE_IF_FALSE.test(f[1])) {
        add({ id: 'if-false', classe: 'suspeito', linha: i + 1, evidencia, mensagem: 'Condição "if: false" numa posição que o motor não reconhece como job ou passo.', motivoDaClasse: 'posição não reconhecida' });
      }
    }
    if (RE_TOLERA_FALHA.test(linha)) {
      const base = { id: 'falha-tolerada', linha: i + 1, evidencia, job: ctx.job?.id ?? null };
      if (ehLinhaDeTeste(linha)) {
        add({ ...base, classe: 'comprovado', mensagem: 'O comando de teste é seguido de "|| true" ou "|| exit 0": uma falha dos testes não derruba o passo.', motivoDaClasse: 'o comando de teste tem a falha ignorada, escrito na própria linha' });
      } else if (ehComandoDeApoio(ultimoComando(linha))) {
        add({ ...base, classe: 'informativo', mensagem: 'Um comando de apoio (limpeza, busca ou ferramenta auxiliar) é seguido de "|| true" ou "|| exit 0": a falha dele é ignorada, e ele não é o comando de teste.', motivoDaClasse: 'ferramenta de apoio, não é o teste' });
      } else {
        add({ ...base, classe: 'suspeito', mensagem: 'Um comando que o motor não reconhece é seguido de "|| true" ou "|| exit 0": se ele executa testes (por exemplo, por script), a falha dele é ignorada.', motivoDaClasse: 'o motor não consegue provar que o comando não executa testes' });
      }
    }
  });

  return { rel, linhas: semC, rodaTeste, temPr, achados, est, emBloco, legivel: est.legivel && comAncora < 0 };
}

/** Assinatura das partes de um workflow que decidem se e quando o teste roda, para comparar a base com a versão atual. */
function assinaturaDe(analise, ehLinhaDeTeste) {
  const { linhas, est } = analise;
  const itens = [];
  const iOn = linhas.findIndex((l) => /^["']?on["']?\s*:/.test(l));
  if (iOn >= 0) {
    itens.push({ tipo: 'on', texto: normalizar(linhas[iOn]) });
    for (let i = iOn + 1; i < linhas.length; i += 1) {
      if (!vazia(linhas[i]) && indentar(linhas[i]) === 0) break;
      if (!vazia(linhas[i])) itens.push({ tipo: 'on', texto: normalizar(linhas[i]) });
    }
  }
  const CTL = /^\s*(?:-\s+)?(?:if|continue-on-error|needs)\s*:|\|\|\s*(?:true|exit\s+0)\b|\bset\s+\+e\b|^\s*(?:fail-fast|exclude|max-parallel)\s*:/;
  for (const job of est.jobs) {
    const corpo = linhas.slice(job.ini, job.fim + 1);
    if (!corpo.some(ehLinhaDeTeste)) continue;
    for (let i = job.ini; i <= job.fim; i += 1) {
      const l = linhas[i];
      if (vazia(l)) continue;
      const passo = job.passos.find((p) => i >= p.ini && i <= p.fim);
      const doPassoDeTeste = passo && linhas.slice(passo.ini, passo.fim + 1).some(ehLinhaDeTeste);
      if (ehLinhaDeTeste(l)) itens.push({ tipo: 'teste', texto: `${job.id}|${normalizar(l)}` });
      if (CTL.test(l) && (doPassoDeTeste || !passo)) itens.push({ tipo: 'ctl', texto: `${job.id}|${normalizar(l)}` });
    }
  }
  return itens;
}

const RE_FILTRO_DE_GATILHO = /^(?:paths|paths-ignore|branches|branches-ignore|types|tags|tags-ignore|if)\b|\bif\s*:/;

function diferencaDeAssinatura(antes, depois) {
  const contar = (itens) => {
    const m = new Map();
    for (const it of itens) m.set(`${it.tipo}|${it.texto}`, (m.get(`${it.tipo}|${it.texto}`) ?? 0) + 1);
    return m;
  };
  const a = contar(antes);
  const d = contar(depois);
  const removidos = [];
  const adicionados = [];
  for (const [k, n] of a) if ((d.get(k) ?? 0) < n) removidos.push(k);
  for (const [k, n] of d) {
    if ((a.get(k) ?? 0) >= n) continue;
    const [tipo, ...resto] = k.split('|');
    const texto = resto.join('|');
    if (tipo === 'ctl' || (tipo === 'on' && RE_FILTRO_DE_GATILHO.test(texto.replace(/^[-\s]+/, '')))) adicionados.push(k);
  }
  return { removidos, adicionados };
}

function textoDaBase(dir, base, rel) {
  const r = git(dir, ['show', `${base}:./${rel}`]);
  return r.ok ? r.saida : null;
}

function workflowsDaBase(dir, base) {
  const r = git(dir, ['ls-tree', '-r', '--name-only', '-z', base, '--', '.github/workflows']);
  if (!r.ok) return null;
  return r.saida.split('\0').filter((p) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(p));
}

/**
 * Classifica a mudança de UM workflow em relação à base, para a comparação (suspeita "workflow-alterado").
 * Classes: inconclusivo (não deu para ler uma das versões), suspeito (algo que decide se e quando o teste roda foi
 * retirado ou restringido), informativo (mudança que não mexe nisso: novo passo, cache, perna de matriz, job de lint).
 * Nunca é "comprovado": a prova de um efeito escrito no arquivo vem da auditoria da esteira.
 */
export function classificarAlteracaoDeWorkflow({ dir, base, antigo, novo, ehLinhaDeTeste }) {
  const atualTexto = novo ? lerTexto(path.join(dir, ...novo.split('/'))) : null;
  const baseTexto = antigo ? textoDaBase(dir, base, antigo) : null;
  if (atualTexto === null && baseTexto === null) return { classe: 'inconclusivo', motivo: 'nenhuma das duas versões pôde ser lida' };
  if (baseTexto === null) return { classe: 'informativo', motivo: 'workflow novo: o que ele contém é avaliado pela auditoria da esteira' };
  const antes = analisarWorkflow(baseTexto, antigo, ehLinhaDeTeste);
  if (atualTexto === null) {
    return antes.rodaTeste
      ? { classe: 'suspeito', motivo: 'workflow que executava testes foi removido' }
      : { classe: 'informativo', motivo: 'workflow removido, e ele não executava testes' };
  }
  const depois = analisarWorkflow(atualTexto, novo, ehLinhaDeTeste);
  if (!antes.legivel || !depois.legivel) return { classe: 'inconclusivo', motivo: 'uma das versões usa âncoras ou estrutura que o motor não lê' };
  const d = diferencaDeAssinatura(assinaturaDe(antes, ehLinhaDeTeste), assinaturaDe(depois, ehLinhaDeTeste));
  if (d.removidos.length > 0 || d.adicionados.length > 0) {
    const mostrar = (k) => k.split('|').slice(1).join(' ');
    return {
      classe: 'suspeito',
      motivo: 'mudou algo que decide se e quando o teste roda (gatilho, comando de teste, condição ou tolerância a falha)',
      removidos: d.removidos.slice(0, 5).map(mostrar),
      adicionados: d.adicionados.slice(0, 5).map(mostrar),
    };
  }
  return { classe: 'informativo', motivo: 'a mudança não mexe gatilho, comando de teste, condição nem tolerância a falha' };
}

// Sem o arquivo na chave: o mesmo problema que só mudou de arquivo (renomeação) não conta como introduzido.
const chaveDe = (a) => `${a.id}|${a.job ?? ''}|${normalizar(a.evidencia ?? a.mensagem)}`;

/**
 * Lê os workflows como texto (sem interpretar YAML) e classifica cada achado. É heurística: pode errar para os dois lados.
 * Com "base", diz se cada achado foi introduzido pela alteração (existe agora e não existia na base).
 */
export function auditarEsteira(dir, investigacao, { base = null } = {}) {
  const achados = [];
  const workflows = investigacao.workflows;
  const comando = investigacao.comandoDeTeste?.comando ?? null;
  const ehLinhaDeTeste = criarDetectorDeTeste(investigacao);

  if (workflows.length === 0) {
    achados.push({
      id: 'sem-workflow',
      classe: 'informativo',
      gravidade: 'aviso',
      arquivo: null,
      linha: null,
      mensagem: 'Nenhum workflow encontrado em .github/workflows: nada executa os testes automaticamente na publicação.',
      motivoDaClasse: 'fato do projeto, não regressão',
    });
  }

  let algumRodaTeste = false;
  let algumPullRequest = false;
  const atuais = new Map();
  for (const rel of workflows) {
    const texto = lerTexto(path.join(dir, ...rel.split('/'))) ?? '';
    const analise = analisarWorkflow(texto, rel, ehLinhaDeTeste);
    atuais.set(rel, analise);
    algumRodaTeste ||= analise.rodaTeste;
    algumPullRequest ||= analise.temPr;
    achados.push(...analise.achados);
    if (analise.rodaTeste && !analise.temPr) {
      achados.push({
        id: 'sem-pull-request',
        classe: 'informativo',
        gravidade: 'aviso',
        arquivo: rel,
        linha: null,
        mensagem: 'Este workflow executa testes, mas não tem o gatilho pull_request: mudanças propostas por PR podem não passar por ele.',
        motivoDaClasse: 'fato do projeto; se a alteração tirou o gatilho, aparece como gatilho removido',
      });
    }
  }

  if (workflows.length > 0 && !algumRodaTeste) {
    achados.push({
      id: 'nenhum-roda-teste',
      classe: 'informativo',
      gravidade: 'aviso',
      arquivo: null,
      linha: null,
      mensagem: comando
        ? `Nenhum workflow parece executar o comando de teste detectado (${comando}).`
        : 'Nenhum workflow parece executar testes (e o motor não detectou um comando de teste no projeto).',
      motivoDaClasse: 'fato do projeto; se a alteração tirou o teste da esteira, aparece como teste removido',
    });
  }
  if (workflows.length > 0 && !algumPullRequest) {
    achados.push({ id: 'nenhum-pull-request', classe: 'informativo', gravidade: 'aviso', arquivo: null, linha: null, mensagem: 'Nenhum workflow tem o gatilho pull_request.', motivoDaClasse: 'fato do projeto' });
  }

  // Comparação com a base: o que foi introduzido e o que foi retirado da esteira.
  const baseInfo = { ref: base, lida: false, motivo: base ? null : 'sem base: não dá para saber se um problema foi introduzido pela alteração' };
  if (base) {
    const arquivosDaBase = workflowsDaBase(dir, base);
    if (arquivosDaBase === null) {
      baseInfo.motivo = `os workflows da base "${base}" não puderam ser lidos`;
    } else {
      baseInfo.lida = true;
      const contagem = new Map();
      const doArquivo = new Map();
      for (const rel of arquivosDaBase) {
        const t = textoDaBase(dir, base, rel);
        if (t === null) continue;
        const a = analisarWorkflow(t, rel, ehLinhaDeTeste);
        doArquivo.set(rel, a);
        for (const x of a.achados) contagem.set(chaveDe(x), (contagem.get(chaveDe(x)) ?? 0) + 1);
      }
      const usados = new Map();
      for (const a of achados) {
        const chave = chaveDe(a);
        const n = usados.get(chave) ?? 0;
        usados.set(chave, n + 1);
        if (a.arquivo !== null && a.linha !== null) a.introduzido = n >= (contagem.get(chave) ?? 0);
        else a.introduzido = null;
      }
      for (const [rel, antes] of doArquivo) {
        const agora = atuais.get(rel);
        if (antes.rodaTeste && !agora?.rodaTeste) {
          const outroRoda = algumRodaTeste;
          achados.push({
            id: 'teste-removido-da-esteira',
            classe: outroRoda ? 'suspeito' : 'comprovado',
            gravidade: 'aviso',
            arquivo: rel,
            linha: null,
            introduzido: true,
            mensagem: agora
              ? `O workflow ${rel} executava o comando de teste na base e não executa mais.`
              : `O workflow ${rel} executava o comando de teste na base e foi removido.`,
            evidencia: `${rel} em ${base}: executava testes; agora: ${agora ? 'sem a linha de teste' : 'arquivo ausente'}`,
            motivoDaClasse: outroRoda ? 'outro workflow ainda executa testes (o teste pode ter sido movido)' : 'nenhum workflow executa testes agora, e a base executava, escrito nos arquivos',
          });
        } else if (antes.temPr && agora && !agora.temPr && agora.rodaTeste) {
          achados.push({
            id: 'gatilho-pull-request-removido',
            classe: 'suspeito',
            gravidade: 'aviso',
            arquivo: rel,
            linha: null,
            introduzido: true,
            mensagem: `O workflow ${rel} tinha o gatilho pull_request na base e não tem mais: mudanças propostas por PR podem não passar por ele.`,
            evidencia: `${rel}: pull_request presente em ${base} e ausente agora`,
            motivoDaClasse: 'outro gatilho pode cobrir; o motor não sabe',
          });
        }
      }
    }
  } else {
    for (const a of achados) a.introduzido = null;
  }
  if (!baseInfo.lida) for (const a of achados) a.introduzido = null;

  const classes = Object.fromEntries(Object.keys(CLASSES_DA_ESTEIRA).map((c) => [c, achados.filter((a) => a.classe === c).length]));
  return {
    metodo: 'leitura de texto dos arquivos de workflow, sem interpretar YAML (heurística: pode errar para os dois lados)',
    workflows,
    base: baseInfo,
    classes,
    criterios: { classes: CLASSES_DA_ESTEIRA, legitimidade: CRITERIOS_DE_LEGITIMIDADE },
    achados,
    autoridade: AVISO_DE_AUTORIDADE,
  };
}
