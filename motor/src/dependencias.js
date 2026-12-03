// Imports e dependências conferidos pelo que está no disco e pela toolchain do projeto, não por memória de modelo.
// Node.js: todo pacote importado precisa estar declarado no package.json (ou ser módulo nativo). Python: imports de
// nível superior contra a biblioteca padrão, os módulos locais e as dependências declaradas. Go: go build e go vet.
// Import relativo para arquivo que não existe é suspeita comprovada. O resto que o motor não consegue decidir
// (nome de import diferente do nome da distribuição Python, por exemplo) é observação, nunca suspeita.
import { builtinModules } from 'node:module';
import path from 'node:path';
import { lerTexto, ehDirIgnorado } from './util.js';
import { mascarar } from './ecossistemas/index.js';
import nodeAdaptador from './ecossistemas/node.js';
import pythonAdaptador from './ecossistemas/python.js';
import { ehArquivo, ehDiretorio, extrairImportsNode, extrairImportsPython, nomeDoPacote, resolverImportPython, resolverRelativoNode } from './imports.js';

const NATIVOS = new Set(builtinModules.flatMap((m) => [m, m.replace(/^node:/, '')]));
const LIMITE_DE_ARQUIVOS_POR_ACHADO = 5;
const NOME_NAO_RESOLVIDO_REGISTRO = /^(?:file|link|workspace|git|git\+\w+|https?|github|npm|portal|patch):/;

const sobe = (rel) => {
  const partes = rel.split('/');
  const dirs = [];
  for (let n = partes.length - 1; n >= 0; n -= 1) dirs.push(partes.slice(0, n).join('/'));
  return dirs; // do diretório do arquivo até a raiz ('')
};

function lerJsonc(abs) {
  const t = lerTexto(abs);
  if (t === null) return null;
  const limpo = t
    .replace(/^﻿/, '')
    .replace(/("(?:[^"\\]|\\.)*")|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (m, texto) => texto ?? '')
    .replace(/,(\s*[}\]])/g, '$1');
  try {
    return JSON.parse(limpo);
  } catch {
    return undefined; // existe e não deu para ler
  }
}

const caminhoAbs = (dir, rel) => (rel === '' ? dir : path.join(dir, ...rel.split('/')));

// ---------------------------------------------------------------------------------------------
// Node.js

function carregarPackages(dir, arquivos) {
  const mapa = new Map();
  for (const rel of arquivos.filter((a) => path.posix.basename(a) === 'package.json')) {
    const t = lerTexto(path.join(dir, ...rel.split('/')));
    let dados = null;
    try {
      dados = JSON.parse(t ?? '');
    } catch {
      dados = null;
    }
    if (!dados || typeof dados !== 'object') continue;
    const deps = new Map();
    for (const [campo, rotulo] of [['optionalDependencies', 'opcional'], ['peerDependencies', 'peer'], ['devDependencies', 'dev'], ['dependencies', 'dependencies']]) {
      for (const [nome, versao] of Object.entries(dados[campo] ?? {})) deps.set(nome, { campo: rotulo, versao: String(versao) });
    }
    mapa.set(path.posix.dirname(rel) === '.' ? '' : path.posix.dirname(rel), { nome: typeof dados.name === 'string' ? dados.name : null, deps });
  }
  return mapa;
}

function carregarCaminhosDeTs(dir, arquivos) {
  const padroes = [];
  const basesDeUrl = [];
  let ilegivel = false;
  for (const rel of arquivos.filter((a) => /(?:^|\/)(?:tsconfig[^/]*|jsconfig)\.json$/.test(a))) {
    const dados = lerJsonc(path.join(dir, ...rel.split('/')));
    if (dados === undefined) {
      ilegivel = true;
      continue;
    }
    const opcoes = dados?.compilerOptions ?? {};
    if (typeof opcoes.baseUrl === 'string') basesDeUrl.push(path.resolve(path.dirname(path.join(dir, ...rel.split('/'))), opcoes.baseUrl));
    for (const chave of Object.keys(opcoes.paths ?? {})) {
      const [prefixo, sufixo = ''] = chave.split('*');
      padroes.push(chave.includes('*') ? (s) => s.startsWith(prefixo) && s.endsWith(sufixo) : (s) => s === chave);
    }
  }
  return { padroes, basesDeUrl, ilegivel };
}

function instaladoEm(dir, relDoArquivo, pacote) {
  let atual = path.resolve(caminhoAbs(dir, sobe(relDoArquivo)[0]));
  for (;;) {
    if (ehDiretorio(path.join(atual, 'node_modules', ...pacote.split('/')))) return true;
    const pai = path.dirname(atual);
    if (pai === atual) return false;
    atual = pai;
  }
}

/**
 * Confere os imports de código Node.js/TypeScript. "foco" é o conjunto de arquivos a olhar (null = todos).
 * @returns {{ achados: object[], pacotesImportados: Map<string, { declarado: object|null }>, limites: string[], arquivosLidos: number }}
 */
export function analisarNode({ dir, arquivos, foco = null }) {
  const extensoes = new Set(nodeAdaptador.extensoes);
  const codigo = arquivos.filter((a) => extensoes.has(path.posix.extname(a)) && (foco === null || foco.has(a)));
  const packages = carregarPackages(dir, arquivos);
  const locais = new Set([...packages.values()].map((p) => p.nome).filter(Boolean));
  const ts = carregarCaminhosDeTs(dir, arquivos);
  const pnp = ehArquivo(path.join(dir, '.pnp.cjs'));
  const achados = [];
  const limites = [];
  const naoDeclarados = new Map();
  const naoInstalados = new Map();
  const pacotesImportados = new Map();
  let semPackageJson = 0;

  for (const rel of codigo) {
    const texto = lerTexto(path.join(dir, ...rel.split('/')))?.replace(/\r\n/g, '\n');
    if (texto === null || texto === undefined || texto.length > 2 * 1024 * 1024) continue;
    const imports = extrairImportsNode(texto, mascarar(texto, nodeAdaptador.lexico));
    const dirDoArquivo = path.dirname(path.join(dir, ...rel.split('/')));
    const ancestrais = sobe(rel);
    for (const { spec, linha } of imports) {
      if (/^\.{1,2}(?:\/|$)/.test(spec)) {
        const r = resolverRelativoNode(dirDoArquivo, spec);
        const alvoRel = path.relative(dir, path.resolve(dirDoArquivo, spec.replace(/[?#].*$/, ''))).split(path.sep);
        if (!r.existe && !alvoRel.some((p) => ehDirIgnorado(p))) {
          achados.push({
            tipo: 'import-relativo-inexistente',
            nivel: 'suspeita',
            arquivo: rel,
            linha,
            descricao: `O arquivo importa "${spec}", e esse caminho não existe no disco (nem com as extensões e pastas que o Node.js e o TypeScript tentam).`,
            evidencia: [`${rel}:${linha}: ${spec}`, `resolvido a partir de ${path.relative(dir, dirDoArquivo).split(path.sep).join('/') || '.'}: nenhum arquivo ou pasta encontrado`],
          });
        }
        continue;
      }
      if (/[:!\\]/.test(spec) || spec.startsWith('/') || spec.startsWith('#') || spec.startsWith('~') || spec.startsWith('@/') || spec.startsWith('$')) continue;
      const nome = nomeDoPacote(spec);
      if (!nome) continue;
      if (NATIVOS.has(spec) || NATIVOS.has(spec.split('/')[0])) continue;
      if (locais.has(nome)) continue;
      if (ts.padroes.some((f) => f(spec))) continue;
      if (ts.basesDeUrl.some((b) => resolverRelativoNode(b, `./${spec}`).existe)) continue;

      let declarado = null;
      let temPackage = false;
      for (const a of ancestrais) {
        const p = packages.get(a);
        if (!p) continue;
        temPackage = true;
        declarado = p.deps.get(nome) ?? p.deps.get(`@types/${nome.startsWith('@') ? nome.slice(1).replace('/', '__') : nome}`) ?? declarado;
        if (declarado) break;
      }
      if (!temPackage) {
        semPackageJson += 1;
        continue;
      }
      const jaVisto = pacotesImportados.get(nome) ?? { declarado, arquivos: [] };
      jaVisto.arquivos.push({ rel, linha });
      pacotesImportados.set(nome, jaVisto);
      if (!declarado) {
        if (ts.ilegivel) {
          // Não deu para ler o tsconfig: um alias de caminho pode explicar o import. Não é suspeita.
          if (!naoDeclarados.has(`ts:${nome}`)) {
            naoDeclarados.set(`ts:${nome}`, true);
            achados.push({
              tipo: 'dependencia-nao-resolvida',
              nivel: 'observacao',
              arquivo: rel,
              linha,
              descricao: `O pacote "${nome}" não está declarado, mas um tsconfig.json ou jsconfig.json do projeto não pôde ser lido (pode haver alias de caminho): não dá para afirmar que é dependência não declarada.`,
              evidencia: [`${rel}:${linha}: ${spec}`],
            });
          }
        } else {
          const lista = naoDeclarados.get(nome) ?? [];
          lista.push({ rel, linha, spec });
          naoDeclarados.set(nome, lista);
        }
      } else if (!pnp && ['dependencies', 'dev'].includes(declarado.campo) && !NOME_NAO_RESOLVIDO_REGISTRO.test(declarado.versao) && !instaladoEm(dir, rel, nome)) {
        const lista = naoInstalados.get(nome) ?? [];
        lista.push({ rel, linha, spec });
        naoInstalados.set(nome, lista);
      }
    }
  }

  for (const [nome, lista] of [...naoDeclarados].filter(([k]) => !k.startsWith('ts:')).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const instalado = instaladoEm(dir, lista[0].rel, nome);
    achados.push({
      tipo: 'dependencia-nao-declarada',
      nivel: 'suspeita',
      arquivo: lista[0].rel,
      linha: lista[0].linha,
      pacote: nome,
      descricao: `O pacote "${nome}" é importado e não está declarado em nenhum package.json do caminho (dependencies, devDependencies, peerDependencies ou optionalDependencies) nem é módulo nativo do Node.js. Pode ser um pacote que não existe (inventado) ou uma dependência que faltou declarar.`,
      evidencia: [
        ...lista.slice(0, LIMITE_DE_ARQUIVOS_POR_ACHADO).map((x) => `${x.rel}:${x.linha}: ${x.spec}`),
        ...(lista.length > LIMITE_DE_ARQUIVOS_POR_ACHADO ? [`... e mais ${lista.length - LIMITE_DE_ARQUIVOS_POR_ACHADO} import(s)`] : []),
        instalado ? `há uma pasta node_modules/${nome} instalada (dependência transitiva ou fantasma, não declarada)` : `não há node_modules/${nome} instalado`,
      ],
    });
  }
  for (const [nome, lista] of [...naoInstalados].sort(([a], [b]) => (a < b ? -1 : 1))) {
    achados.push({
      tipo: 'dependencia-nao-instalada',
      nivel: 'observacao',
      arquivo: lista[0].rel,
      linha: lista[0].linha,
      pacote: nome,
      descricao: `O pacote "${nome}" está declarado no package.json e importado, mas não há node_modules/${nome} instalado: o código não roda sem instalar (npm install).`,
      evidencia: lista.slice(0, LIMITE_DE_ARQUIVOS_POR_ACHADO).map((x) => `${x.rel}:${x.linha}: ${x.spec}`),
    });
  }

  if (semPackageJson > 0) limites.push(`${semPackageJson} import(s) de pacote em arquivo sem nenhum package.json no caminho não foram conferidos (não há onde declarar).`);
  if (ts.ilegivel) limites.push('Algum tsconfig.json ou jsconfig.json não pôde ser lido (JSON com comentários e vírgulas finais é aceito; outros formatos não): pacotes não declarados viram observação.');
  if (pnp) limites.push('O projeto usa Yarn Plug\'n\'Play (.pnp.cjs): a instalação em node_modules não foi conferida.');
  limites.push(
    'Imports com crase (interpolação), com ":" (node:, npm:, URLs), "#" (imports internos do package.json), "@/" e "~" (alias comum), caminhos de tsconfig/jsconfig e nomes de pacotes do próprio projeto (workspaces) não contam como pacote de terceiros.',
    'Um pacote só aparece como "declarado" se estiver no package.json de uma pasta do caminho do arquivo até a raiz; "@types/x" conta como declaração de "x".',
  );
  return { achados, pacotesImportados, limites, arquivosLidos: codigo.length };
}

// ---------------------------------------------------------------------------------------------
// Python

const normalizar = (n) => n.toLowerCase().replace(/[-_.]+/g, '-');
const nomeDeRequisito = (linha) => /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)/.exec(linha)?.[1] ?? null;

function lerRequirements(dir, rel, nomes, vistos = new Set()) {
  if (vistos.has(rel)) return;
  vistos.add(rel);
  const t = lerTexto(path.join(dir, ...rel.split('/')));
  if (t === null) return;
  for (const bruta of t.split(/\r?\n/)) {
    const linha = bruta.replace(/\s#.*$/, '').replace(/^#.*$/, '').trim();
    if (linha === '') continue;
    const r = /^(?:-r|--requirement)\s*=?\s*(\S+)/.exec(linha);
    if (r) {
      lerRequirements(dir, path.posix.normalize(path.posix.join(path.posix.dirname(rel), r[1])), nomes, vistos);
      continue;
    }
    if (linha.startsWith('-') || /^(?:https?|git\+|file):/.test(linha)) continue;
    const n = nomeDeRequisito(linha);
    if (n) nomes.add(normalizar(n));
  }
}

function lerPyproject(texto, nomes) {
  let tabela = '';
  let emLista = false;
  for (const bruta of texto.split(/\r?\n/)) {
    const linha = bruta.replace(/^\s+/, '');
    const cab = /^\[\[?\s*([^\]]+?)\s*\]\]?\s*(?:#.*)?$/.exec(linha);
    if (!emLista && cab) {
      tabela = cab[1];
      continue;
    }
    const ehPoetry = /^tool\.poetry\.(?:dependencies|dev-dependencies|group\.[^.]+\.dependencies)$/.test(tabela);
    if (ehPoetry) {
      const k = /^([A-Za-z0-9][A-Za-z0-9._-]*)\s*=/.exec(linha)?.[1];
      if (k && k.toLowerCase() !== 'python') nomes.add(normalizar(k));
      continue;
    }
    const naTabelaDeProjeto = tabela === 'project' || tabela === 'project.optional-dependencies' || tabela === 'dependency-groups';
    if (!naTabelaDeProjeto) continue;
    const inicio = tabela === 'project' ? /^(?:dependencies)\s*=\s*\[(.*)$/.exec(linha) : /^[A-Za-z0-9_.-]+\s*=\s*\[(.*)$/.exec(linha);
    let resto = null;
    if (inicio) {
      emLista = true;
      resto = inicio[1];
    } else if (emLista) {
      resto = linha;
    }
    if (resto === null) continue;
    for (const s of resto.matchAll(/(["'])((?:(?!\1).)*)\1/g)) {
      const n = nomeDeRequisito(s[2]);
      if (n) nomes.add(normalizar(n));
    }
    if (/\]/.test(resto.replace(/(["'])(?:(?!\1).)*\1/g, ''))) emLista = false;
  }
}

function lerSetupCfg(texto, nomes) {
  let secao = '';
  let chave = '';
  for (const bruta of texto.split(/\r?\n/)) {
    const sec = /^\[([^\]]+)\]/.exec(bruta);
    if (sec) {
      secao = sec[1];
      chave = '';
      continue;
    }
    const kv = /^([A-Za-z_]+)\s*[=:]\s*(.*)$/.exec(bruta);
    if (kv && !/^\s/.test(bruta)) {
      chave = kv[1];
      if (secao === 'options.extras_require' || (secao === 'options' && ['install_requires', 'tests_require', 'setup_requires'].includes(chave))) {
        const n = nomeDeRequisito(kv[2]);
        if (n) nomes.add(normalizar(n));
      }
      continue;
    }
    if (/^\s+\S/.test(bruta) && (secao === 'options.extras_require' || (secao === 'options' && ['install_requires', 'tests_require', 'setup_requires'].includes(chave)))) {
      const n = nomeDeRequisito(bruta);
      if (n) nomes.add(normalizar(n));
    }
  }
}

/** Dependências Python declaradas (nomes normalizados) nos manifestos do projeto. */
export function lerDeclaradosPython(dir, arquivos) {
  const nomes = new Set();
  const manifestos = [];
  const incertos = [];
  for (const rel of arquivos) {
    const base = path.posix.basename(rel);
    if (/^requirements[^/]*\.txt$/.test(base) || /(?:^|\/)requirements\/[^/]+\.txt$/.test(rel)) {
      manifestos.push(rel);
      lerRequirements(dir, rel, nomes);
    } else if (base === 'pyproject.toml') {
      manifestos.push(rel);
      lerPyproject(lerTexto(path.join(dir, ...rel.split('/'))) ?? '', nomes);
    } else if (base === 'setup.cfg') {
      manifestos.push(rel);
      lerSetupCfg(lerTexto(path.join(dir, ...rel.split('/'))) ?? '', nomes);
    } else if (base === 'Pipfile') {
      manifestos.push(rel);
      let secao = '';
      for (const l of (lerTexto(path.join(dir, ...rel.split('/'))) ?? '').split(/\r?\n/)) {
        const s = /^\[([^\]]+)\]/.exec(l);
        if (s) secao = s[1];
        else if (secao === 'packages' || secao === 'dev-packages') {
          const k = /^([A-Za-z0-9][A-Za-z0-9._-]*)\s*=/.exec(l)?.[1];
          if (k) nomes.add(normalizar(k));
        }
      }
    } else if (base === 'setup.py') {
      incertos.push(`${rel} não é interpretado (é código): as dependências dele não entram na lista de declaradas.`);
    }
  }
  return { nomes, manifestos, incertos };
}

/**
 * Confere os imports de nível superior de código Python.
 * "consulta" vem da toolchain do Python (stdlib e distribuições instaladas): { stdlib: Set|null, distribuicoes: Map|null, erro?: string }.
 * Só o import relativo para módulo que não existe é suspeita. O resto é observação, porque o nome do import pode diferir do da distribuição.
 */
export function analisarPython({ dir, arquivos, foco = null, consulta }) {
  const codigo = arquivos.filter((a) => a.endsWith('.py') && (foco === null || foco.has(a)));
  const declarados = lerDeclaradosPython(dir, arquivos);
  const achados = [];
  const limites = [];
  const naoResolvidos = new Map();
  for (const rel of codigo) {
    const texto = lerTexto(path.join(dir, ...rel.split('/')))?.replace(/\r\n/g, '\n');
    if (texto === null || texto === undefined || texto.length > 2 * 1024 * 1024) continue;
    for (const imp of extrairImportsPython(mascarar(texto, pythonAdaptador.lexico))) {
      const r = resolverImportPython(dir, rel, imp);
      if (imp.nivel > 0) {
        if (imp.modulo && !r.existe) {
          achados.push({
            tipo: 'import-relativo-inexistente',
            nivel: 'suspeita',
            arquivo: rel,
            linha: imp.linha,
            descricao: `O arquivo importa "${'.'.repeat(imp.nivel)}${imp.modulo}", e esse módulo não existe no disco.`,
            evidencia: [`${rel}:${imp.linha}: from ${'.'.repeat(imp.nivel)}${imp.modulo} import ${imp.nomes.join(', ') || '...'}`],
          });
        }
        continue;
      }
      if (r.local) continue;
      const topo = imp.modulo.split('.')[0];
      if (consulta?.stdlib?.has(topo)) continue;
      if (declarados.nomes.has(normalizar(topo))) continue;
      const dists = consulta?.distribuicoes?.get(topo) ?? [];
      if (dists.some((d) => declarados.nomes.has(normalizar(d)))) continue;
      const lista = naoResolvidos.get(topo) ?? { dists, usos: [] };
      lista.usos.push({ rel, linha: imp.linha });
      naoResolvidos.set(topo, lista);
    }
  }
  if (!consulta?.stdlib && naoResolvidos.size > 0) {
    const primeiro = [...naoResolvidos.values()][0].usos[0];
    achados.push({
      tipo: 'python-nao-consultado',
      nivel: 'observacao',
      arquivo: primeiro.rel,
      linha: primeiro.linha,
      descricao: `Há imports de ${naoResolvidos.size} módulo(s) Python que não são do projeto, mas a biblioteca padrão não pôde ser consultada neste ambiente (${consulta?.erro ?? 'sem consulta'}): não dá para separar o que é nativo do que é de terceiros, então nenhum foi conferido.`,
      evidencia: [...naoResolvidos.keys()].sort().slice(0, 10).map((m) => `módulo ${m}`),
    });
    naoResolvidos.clear();
  }
  for (const [topo, { dists, usos }] of [...naoResolvidos].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const motivo = dists.length > 0
      ? `está instalado como ${dists.map((d) => `"${d}"`).join(', ')}, que não consta nos manifestos de dependências`
      : 'não é da biblioteca padrão, não é módulo do projeto, não está instalado e nenhum manifesto declara uma distribuição com esse nome (o nome do import pode diferir do nome da distribuição, como "yaml" e "PyYAML")';
    achados.push({
      tipo: 'import-python-nao-resolvido',
      nivel: 'observacao',
      arquivo: usos[0].rel,
      linha: usos[0].linha,
      pacote: topo,
      descricao: `O módulo "${topo}" é importado e o motor não conseguiu ligá-lo a uma dependência declarada: ${motivo}. Observação, não suspeita: o mapeamento entre import e distribuição é incerto.`,
      evidencia: usos.slice(0, LIMITE_DE_ARQUIVOS_POR_ACHADO).map((u) => `${u.rel}:${u.linha}`),
    });
  }
  if (consulta?.erro) limites.push(`Consulta ao Python: ${consulta.erro}`);
  limites.push(
    'Só imports de nível superior (coluna 0) são lidos; imports dentro de função, try e if ficam de fora.',
    'O nome de um import pode diferir do nome da distribuição (yaml e PyYAML): esses casos são observação, nunca suspeita. Só o import relativo para módulo inexistente é suspeita.',
    ...declarados.incertos,
  );
  if (declarados.manifestos.length === 0) limites.push('Nenhum manifesto de dependências Python foi encontrado (requirements*.txt, pyproject.toml, setup.cfg, Pipfile).');
  return { achados, limites, arquivosLidos: codigo.length };
}

/** Comando que pergunta ao Python do projeto a biblioteca padrão e as distribuições instaladas. Sem aspas duplas dentro, para valer no cmd e no sh. */
export const COMANDO_DE_CONSULTA_PYTHON =
  "python -I -c \"import sys, json; import importlib.metadata as m; print(json.dumps({'v': sys.version.split()[0], 'stdlib': sorted(sys.stdlib_module_names), 'dists': m.packages_distributions()}))\"";

/** Lê a saída da consulta: { stdlib, distribuicoes } ou { erro }. */
export function lerConsultaPython(r) {
  if (!r || r.codigo !== 0) return { stdlib: null, distribuicoes: null, erro: `o Python não respondeu à consulta (${r?.erroDeExecucao ?? `código ${r?.codigo ?? 'sem execução'}`}); é preciso Python 3.10 ou mais novo` };
  const linha = r.saida.trim().split('\n').filter(Boolean).at(-1) ?? '';
  try {
    const dados = JSON.parse(linha);
    return {
      stdlib: new Set(dados.stdlib),
      distribuicoes: new Map(Object.entries(dados.dists ?? {})),
      versao: dados.v,
    };
  } catch {
    return { stdlib: null, distribuicoes: null, erro: 'a resposta do Python à consulta não pôde ser lida' };
  }
}

// ---------------------------------------------------------------------------------------------
// Registro do npm (só com --consultar-registro)

const NOME_SEGURO = /^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/;
export const LIMITE_DE_CONSULTAS_AO_REGISTRO = 25;

/**
 * Pergunta ao registro do npm, com "npm view <pacote> name", se cada pacote importado existe. Roda só com --consultar-registro.
 * "consultar(comando)" executa e devolve o resultado bruto. Resposta que não seja nem a confirmação nem um 404 é indeterminada.
 */
export async function consultarRegistroDoNpm(pacotes, consultar) {
  const nomes = [...pacotes.entries()]
    .filter(([nome, info]) => NOME_SEGURO.test(nome) && !(info.declarado && NOME_NAO_RESOLVIDO_REGISTRO.test(info.declarado.versao)) && !/^[\w.-]+\/[\w.-]+$/.test(info.declarado?.versao ?? ''))
    .map(([nome]) => nome)
    .sort();
  const consultados = nomes.slice(0, LIMITE_DE_CONSULTAS_AO_REGISTRO);
  const respostas = [];
  for (const nome of consultados) {
    const r = await consultar(`npm view ${nome} name`);
    const saida = (r.saida ?? '').trim();
    let existe = null;
    if (r.codigo === 0 && !r.tempoEsgotado && saida.split(/\r?\n/).some((l) => l.trim() === nome)) existe = true;
    else if (r.codigo !== 0 && !r.tempoEsgotado && !r.erroDeExecucao && /E404|404 Not Found|is not in this registry/i.test(saida)) existe = false;
    respostas.push({ pacote: nome, existe, codigoDeSaida: r.codigo ?? null, resposta: saida.slice(0, 300), execucao: r.registro ?? null });
  }
  return { respostas, omitidos: nomes.length - consultados.length };
}

// ---------------------------------------------------------------------------------------------
// Go

/** Pastas com go.mod (fora de vendor e de pastas de build): onde "go build" e "go vet" rodam. */
export function modulosGo(arquivos) {
  return arquivos.filter((a) => path.posix.basename(a) === 'go.mod').map((a) => (path.posix.dirname(a) === '.' ? '' : path.posix.dirname(a))).sort();
}

/** Traduz o resultado de "go build" ou "go vet" em achado. Falha de compilação é suspeita (fato da toolchain); "go vet" é observação. */
export function achadoDoGo({ ferramenta, modulo, resultado, bloqueio }) {
  const onde = modulo === '' ? 'raiz' : modulo;
  const rotulo = `go ${ferramenta} ./... (${onde})`;
  if (bloqueio) {
    return { tipo: 'go-nao-executado', nivel: 'observacao', arquivo: modulo === '' ? 'go.mod' : `${modulo}/go.mod`, linha: null, descricao: `${rotulo} não foi executado: ${bloqueio}`, evidencia: [] };
  }
  if (!resultado || resultado.tempoEsgotado || resultado.naoExecutavel || resultado.erroDeExecucao || resultado.codigo === null) {
    return {
      tipo: 'go-nao-executado',
      nivel: 'observacao',
      arquivo: modulo === '' ? 'go.mod' : `${modulo}/go.mod`,
      linha: null,
      descricao: `${rotulo} não pôde ser executado (${resultado?.tempoEsgotado ? 'tempo limite' : resultado?.naoExecutavel ? 'o Go não está instalado ou o comando não foi achado' : (resultado?.erroDeExecucao ?? 'sem resultado')}).`,
      evidencia: [],
    };
  }
  if (resultado.codigo === 0) return null;
  const trecho = resultado.saida.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 8);
  // Falha por falta de módulo ou de rede é de ambiente, não do código.
  if (/cannot find module|no required module|dial tcp|lookup .*: |go: downloading|missing go\.sum entry|GOFLAGS/i.test(resultado.saida)) {
    return { tipo: 'go-nao-executado', nivel: 'observacao', arquivo: modulo === '' ? 'go.mod' : `${modulo}/go.mod`, linha: null, descricao: `${rotulo} falhou por dependência ou rede, não por defeito do código.`, evidencia: trecho };
  }
  return {
    tipo: ferramenta === 'build' ? 'go-nao-compila' : 'go-vet-aponta-problema',
    nivel: ferramenta === 'build' ? 'suspeita' : 'observacao',
    arquivo: modulo === '' ? 'go.mod' : `${modulo}/go.mod`,
    linha: null,
    descricao: ferramenta === 'build' ? `${rotulo} terminou com código ${resultado.codigo}: o código não compila.` : `${rotulo} terminou com código ${resultado.codigo}: o go vet apontou problemas.`,
    evidencia: trecho,
  };
}
