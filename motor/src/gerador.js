// Gerador opcional de testes por IA, sem fornecedor obrigatório (--gerador "<comando>").
// O motor entrega ao comando, por stdin, um JSON com os critérios de aceitação, a documentação e as assinaturas
// públicas (nomes exportados e parâmetros) e os contratos declarados (tipos, JSDoc, type hints, docstrings; ver contratos.js), NUNCA o corpo das funções. O comando escreve testes numa pasta
// (DIRETORIO_DOS_GERADOS) do diretório em que roda. Os testes rodam numa cópia do projeto e ficam no relatório
// como hipótese, separada de evidência: nunca são base de aprovação e nunca bloqueiam.
import fs from 'node:fs';
import path from 'node:path';
import { lerTexto, ehDirIgnorado } from './util.js';
import { adaptadorDoArquivo, mascarar } from './ecossistemas/index.js';
export { coletarContratos } from './contratos.js';

export const DIRETORIO_DOS_GERADOS = 'contraprova_gerados';
export const LIMITES_DO_GERADOR = { arquivos: 50, bytesPorArquivo: 256 * 1024, bytesNoTotal: 1024 * 1024 };
const LIMITE_DE_ARQUIVOS_DE_CODIGO = 300;
const LIMITE_DE_SIMBOLOS = 2000;
const LIMITE_DE_DOCUMENTOS = 20;
const LIMITE_DE_BYTES_POR_DOCUMENTO = 40 * 1024;
const LIMITE_DE_BYTES_DE_DOCUMENTACAO = 200 * 1024;

export const AVISO_DO_GERADOR =
  'Os testes gerados são hipóteses: o motor não sabe se foram escritos a partir da especificação ou do que o código faz hoje. Eles nunca aprovam e nunca bloqueiam; só podem deixar a decisão inconclusiva.';

const compactar = (t) => t.replace(/\s+/g, ' ').trim().slice(0, 200);

function simbolosDeNode(texto) {
  const m = mascarar(texto, { comentarioDeLinha: ['//'], comentarioDeBloco: [['/*', '*/']], textos: [{ delimitador: '"' }, { delimitador: "'" }, { delimitador: '`', multilinha: true }] });
  const achados = [];
  const params = (re, mapa) => {
    for (const x of m.matchAll(re)) {
      const tipo = mapa.tipo ?? 'funcao';
      const p = x.indices[mapa.params] ? texto.slice(x.indices[mapa.params][0], x.indices[mapa.params][1]) : null;
      achados.push({ nome: x[mapa.nome], tipo, parametros: p === null ? null : compactar(p) });
    }
  };
  params(/(?<![.\w$])export\s+(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*\(([^()]*)\)/dg, { nome: 1, params: 2 });
  params(/(?<![.\w$])export\s+(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/dg, { nome: 1, tipo: 'classe' });
  params(/(?<![.\w$])export\s+(?:interface|type|enum)\s+([A-Za-z_$][\w$]*)/dg, { nome: 1, tipo: 'tipo' });
  params(/(?<![.\w$])export\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:function\s*\*?\s*[\w$]*\s*)?\(([^()]*)\)\s*(?::\s*[^=>{]+)?(?:=>|\{)/dg, { nome: 1, params: 2 });
  const comoFuncao = new Set(achados.map((a) => a.nome));
  for (const x of m.matchAll(/(?<![.\w$])export\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g)) {
    if (!comoFuncao.has(x[1])) achados.push({ nome: x[1], tipo: 'valor', parametros: null });
  }
  for (const x of m.matchAll(/(?<![.\w$])export\s*\{([^}]*)\}(?!\s*from)/g)) {
    for (const parte of texto.slice(x.index + x[0].indexOf('{') + 1, x.index + x[0].lastIndexOf('}')).split(',')) {
      const nome = /(?:\bas\s+)?([A-Za-z_$][\w$]*)\s*$/.exec(parte.trim())?.[1];
      if (nome) achados.push({ nome, tipo: 'exportado', parametros: null });
    }
  }
  for (const x of m.matchAll(/(?<![.\w$])(?:module\.)?exports\.([A-Za-z_$][\w$]*)\s*=/g)) achados.push({ nome: x[1], tipo: 'exportado', parametros: null });
  for (const x of m.matchAll(/(?<![.\w$])module\.exports\s*=\s*\{([^}]*)\}/g)) {
    for (const parte of x[1].split(',')) {
      const nome = /^\s*([A-Za-z_$][\w$]*)\s*(?::|$)/.exec(parte)?.[1];
      if (nome) achados.push({ nome, tipo: 'exportado', parametros: null });
    }
  }
  return achados;
}

function simbolosDePython(texto) {
  const achados = [];
  for (const linha of texto.split('\n')) {
    const f = /^(?:async\s+)?def\s+([A-Za-z]\w*)\s*\(([^)]*)/.exec(linha);
    if (f) achados.push({ nome: f[1], tipo: 'funcao', parametros: compactar(f[2]) });
    const c = /^class\s+([A-Za-z]\w*)/.exec(linha);
    if (c) achados.push({ nome: c[1], tipo: 'classe', parametros: null });
  }
  return achados;
}

function simbolosDeGo(texto) {
  const achados = [];
  for (const linha of texto.split('\n')) {
    const f = /^func\s+(?:\(\s*\w*\s*\*?\s*(\w+)[^)]*\)\s*)?([A-Z]\w*)\s*(?:\[[^\]]*\])?\(([^)]*)/.exec(linha);
    if (f) achados.push({ nome: f[1] ? `${f[1]}.${f[2]}` : f[2], tipo: f[1] ? 'metodo' : 'funcao', parametros: compactar(f[3]) });
    const t = /^type\s+([A-Z]\w*)\s+(?:struct|interface)/.exec(linha);
    if (t) achados.push({ nome: t[1], tipo: 'tipo', parametros: null });
  }
  return achados;
}

/**
 * Nomes públicos (e a lista de parâmetros das funções) dos arquivos de código, sem corpo e sem arquivos de teste.
 * @returns {{ assinaturas: Array<{ arquivo: string, simbolos: object[] }>, omitidos: number }}
 */
export function coletarAssinaturas(dir, arquivos) {
  const assinaturas = [];
  let simbolos = 0;
  let omitidos = 0;
  for (const rel of arquivos) {
    const adaptador = adaptadorDoArquivo(rel);
    if (!adaptador || adaptador.ehArquivoDeTeste(rel) || !['node', 'python', 'go'].includes(adaptador.id)) continue;
    if (assinaturas.length >= LIMITE_DE_ARQUIVOS_DE_CODIGO || simbolos >= LIMITE_DE_SIMBOLOS) {
      omitidos += 1;
      continue;
    }
    const texto = lerTexto(path.join(dir, ...rel.split('/')))?.replace(/\r\n/g, '\n');
    if (texto === null || texto === undefined || texto.length > 1024 * 1024) continue;
    const lista = adaptador.id === 'node' ? simbolosDeNode(texto) : adaptador.id === 'python' ? simbolosDePython(texto) : simbolosDeGo(texto);
    const unicos = [...new Map(lista.map((s) => [`${s.nome}:${s.tipo}`, s])).values()];
    if (unicos.length === 0) continue;
    simbolos += unicos.length;
    assinaturas.push({ arquivo: rel, simbolos: unicos });
  }
  return { assinaturas, omitidos };
}

/** README e documentos em docs/ (Markdown), cortados nos limites. É o único texto livre do projeto que o gerador recebe. */
export function coletarDocumentacao(dir) {
  const documentos = [];
  let bytes = 0;
  let cortados = 0;
  const candidatos = [];
  try {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isFile() && /^readme[^/]*\.(?:md|markdown)$/i.test(e.name)) candidatos.push(e.name);
    }
  } catch {
    // sem raiz legível
  }
  candidatos.sort();
  const visitar = (rel) => {
    let entradas;
    try {
      entradas = fs.readdirSync(path.join(dir, ...rel.split('/')), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
    } catch {
      return;
    }
    for (const e of entradas) {
      const filho = `${rel}/${e.name}`;
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        if (!ehDirIgnorado(e.name)) visitar(filho);
      } else if (e.isFile() && /\.(?:md|markdown)$/i.test(e.name)) candidatos.push(filho);
    }
  };
  visitar('docs');
  for (const rel of candidatos) {
    if (documentos.length >= LIMITE_DE_DOCUMENTOS || bytes >= LIMITE_DE_BYTES_DE_DOCUMENTACAO) {
      cortados += 1;
      continue;
    }
    const texto = lerTexto(path.join(dir, ...rel.split('/')));
    if (texto === null) continue;
    const parte = texto.slice(0, LIMITE_DE_BYTES_POR_DOCUMENTO);
    if (parte.length < texto.length) cortados += 1;
    bytes += parte.length;
    documentos.push({ arquivo: rel, texto: parte });
  }
  return { documentos, cortados };
}

/** O JSON que o gerador recebe por stdin. Nunca inclui corpo de função: só critérios, documentação e assinaturas. */
export function montarEntradaDoGerador({ criterios, documentacao, assinaturas, contratos = [] }) {
  return JSON.stringify(
    {
      versao: 1,
      instrucoes: `Escreva testes que verifiquem os critérios e a documentação, a partir da especificação e não do que o código faz hoje. Grave os arquivos na pasta "${DIRETORIO_DOS_GERADOS}/" do diretório atual (ela vira uma pasta de primeiro nível do projeto, então "../src/x" funciona). O código-fonte não é enviado, nunca o corpo das funções: só os nomes públicos (assinaturas) e os contratos declarados (tipos, JSDoc, type hints e docstrings). Cada item de "contratos" traz a origem (arquivo:linha) e a natureza: "contrato declarado" (o autor escreveu o tipo ou a documentação) ou "hipótese" (só o nome e os parâmetros: não trate como especificação).`,
      diretorioDeSaida: DIRETORIO_DOS_GERADOS,
      criterios: criterios.map((c) => ({ id: c.id, descricao: c.descricao, comando: c.comando, esperado: c.esperado })),
      documentacao,
      assinaturas,
      contratos,
    },
    null,
    2,
  );
}

/**
 * Lê os arquivos que o gerador deixou em <raiz>/DIRETORIO_DOS_GERADOS. Só arquivos comuns, sem links simbólicos, dentro dos limites.
 * @returns {{ arquivos: Array<{ rel: string, conteudo: Buffer }>, rejeitados: string[] }}
 */
export function lerGerados(raiz) {
  const base = path.join(raiz, DIRETORIO_DOS_GERADOS);
  const arquivos = [];
  const rejeitados = [];
  let total = 0;
  const visitar = (rel) => {
    let entradas;
    try {
      entradas = fs.readdirSync(path.join(base, ...rel.split('/').filter(Boolean)), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
    } catch {
      return;
    }
    for (const e of entradas) {
      const filho = rel ? `${rel}/${e.name}` : e.name;
      if (e.isSymbolicLink()) rejeitados.push(`${filho}: link simbólico`);
      else if (e.isDirectory()) visitar(filho);
      else if (e.isFile()) {
        const abs = path.join(base, ...filho.split('/'));
        const tamanho = fs.statSync(abs).size;
        if (arquivos.length >= LIMITES_DO_GERADOR.arquivos) rejeitados.push(`${filho}: passou do limite de ${LIMITES_DO_GERADOR.arquivos} arquivos`);
        else if (tamanho > LIMITES_DO_GERADOR.bytesPorArquivo || total + tamanho > LIMITES_DO_GERADOR.bytesNoTotal) rejeitados.push(`${filho}: grande demais`);
        else {
          total += tamanho;
          arquivos.push({ rel: filho, conteudo: fs.readFileSync(abs) });
        }
      }
    }
  };
  visitar('');
  return { arquivos, rejeitados };
}

/** Comando padrão para rodar os testes gerados, por ecossistema do projeto; null se o motor não tem um padrão. */
export function comandoPadraoDosGerados(ecossistema) {
  if (ecossistema === 'node') return `node --test "${DIRETORIO_DOS_GERADOS}/**/*.js"`;
  if (ecossistema === 'python') return `python -m unittest discover -s ${DIRETORIO_DOS_GERADOS}`;
  return null;
}

/** O comando que o gerador pode indicar na última linha JSON do stdout: {"comando": "..."}; null se não indicou. */
export function comandoIndicadoPeloGerador(saida) {
  const linha = (saida ?? '').trim().split(/\r?\n/).filter(Boolean).at(-1) ?? '';
  try {
    const dados = JSON.parse(linha);
    return typeof dados?.comando === 'string' && dados.comando.trim() !== '' ? dados.comando : null;
  } catch {
    return null;
  }
}
