// Leitura e resolução de imports de código Node.js/TypeScript e Python, sem executar nada.
// É a base das verificações independentes de dependências (dependencias.js) e do cruzamento
// entre sinais e testes (placeholders.js). Tudo aqui é heurística textual sobre código mascarado
// (sem comentários nem o conteúdo de textos), então cada resultado diz o que viu, não o que "deveria" existir.
import fs from 'node:fs';
import path from 'node:path';

const EXTENSOES_DE_RESOLUCAO = ['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.mts', '.cts', '.json'];
const TROCAS_DE_EXTENSAO = { '.js': ['.ts', '.tsx', '.jsx'], '.mjs': ['.mts'], '.cjs': ['.cts'], '.jsx': ['.tsx'] };

export const linhaDoIndice = (texto, i) => {
  let n = 1;
  for (let k = texto.indexOf('\n'); k !== -1 && k < i; k = texto.indexOf('\n', k + 1)) n += 1;
  return n;
};

export const ehArquivo = (abs) => {
  try {
    return fs.statSync(abs).isFile();
  } catch {
    return false;
  }
};

export const ehDiretorio = (abs) => {
  try {
    return fs.statSync(abs).isDirectory();
  } catch {
    return false;
  }
};

/**
 * Especificadores de import de um arquivo Node.js ou TypeScript: "import ... from", "export ... from",
 * "import 'x'", "import('x')" e "require('x')". Só aspas simples e duplas contam (um texto com crase pode ter
 * interpolação e não é um nome fixo). A busca roda no texto mascarado, então imports dentro de comentários e
 * de textos não aparecem; o nome vem do texto original, na mesma posição.
 * @returns {Array<{ spec: string, linha: number }>}
 */
export function extrairImportsNode(texto, mascarado) {
  const achados = [];
  const vistos = new Set();
  const regras = [
    /(?<![.\w$])(?:import|export)\b[^'"`;]*?(?<![.\w$])from\s*(['"])/g,
    /(?<![.\w$])import\s*(['"])/g,
    /(?<![.\w$])(?:require|import)\s*\(\s*(['"])/g,
  ];
  for (const re of regras) {
    for (const m of mascarado.matchAll(re)) {
      const inicio = m.index + m[0].length;
      const aspas = m[1];
      const fim = texto.indexOf(aspas, inicio);
      if (fim === -1) continue;
      const spec = texto.slice(inicio, fim);
      if (spec.includes('\n') || spec === '') continue;
      if (vistos.has(inicio)) continue;
      vistos.add(inicio);
      achados.push({ spec, linha: linhaDoIndice(texto, inicio) });
    }
  }
  return achados.sort((a, b) => a.linha - b.linha);
}

/**
 * Resolve um import relativo ("./x", "../y") como o Node.js e o TypeScript fariam: o arquivo exato, depois
 * trocas de extensão (x.js pode ser x.ts), depois as extensões comuns, depois a pasta (package.json main ou index).
 * @returns {{ existe: boolean, arquivo: string|null }} arquivo é o caminho absoluto resolvido; existe sem arquivo quer dizer pasta sem ponto de entrada reconhecido.
 */
export function resolverRelativoNode(dirDoArquivo, spec) {
  const limpo = spec.replace(/[?#].*$/, '');
  const base = path.resolve(dirDoArquivo, limpo);
  const tentativas = [base];
  const ext = path.extname(base);
  for (const e of TROCAS_DE_EXTENSAO[ext] ?? []) tentativas.push(base.slice(0, -ext.length) + e);
  for (const e of EXTENSOES_DE_RESOLUCAO) tentativas.push(base + e);
  for (const t of tentativas) if (ehArquivo(t)) return { existe: true, arquivo: t };
  if (ehDiretorio(base)) {
    try {
      const pj = JSON.parse(fs.readFileSync(path.join(base, 'package.json'), 'utf8'));
      if (typeof pj.main === 'string') {
        const viaMain = resolverRelativoNode(base, `./${pj.main}`);
        if (viaMain.arquivo) return viaMain;
      }
    } catch {
      // sem package.json legível: tenta o index
    }
    for (const e of EXTENSOES_DE_RESOLUCAO) {
      const indice = path.join(base, `index${e}`);
      if (ehArquivo(indice)) return { existe: true, arquivo: indice };
    }
    return { existe: true, arquivo: null };
  }
  return { existe: false, arquivo: null };
}

/** Nome do pacote npm de um especificador: "@a/b/c" vira "@a/b", "x/y" vira "x". Devolve null se não parece um nome de pacote. */
export function nomeDoPacote(spec) {
  const partes = spec.split('/');
  const nome = spec.startsWith('@') ? partes.slice(0, 2).join('/') : partes[0];
  return /^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/.test(nome) ? nome : null;
}

/**
 * Imports de nível superior de um arquivo Python (começam na coluna 0): "import a.b, c" e "from x.y import z".
 * Imports dentro de função, de "try" ou de "if TYPE_CHECKING" ficam de fora de propósito (são opcionais com frequência).
 * @returns {Array<{ nivel: number, modulo: string, nomes: string[], linha: number }>} nivel é o número de pontos de um import relativo (0 = absoluto).
 */
export function extrairImportsPython(mascarado) {
  const achados = [];
  const linhas = mascarado.split('\n');
  for (let i = 0; i < linhas.length; i += 1) {
    const l = linhas[i].replace(/\r$/, '');
    let m = /^import\s+(.+?)\s*$/.exec(l);
    if (m) {
      for (const parte of m[1].split(',')) {
        const mm = /^\s*([A-Za-z_][\w.]*)(?:\s+as\s+\w+)?\s*$/.exec(parte);
        if (mm) achados.push({ nivel: 0, modulo: mm[1], nomes: [], linha: i + 1 });
      }
      continue;
    }
    m = /^from\s+(\.*)([A-Za-z_][\w.]*)?\s+import\s+(.*)$/.exec(l);
    if (m && (m[1] !== '' || m[2])) {
      const nomes = m[3].replace(/[()\\]/g, ' ').split(',').map((n) => /^\s*([A-Za-z_]\w*)/.exec(n)?.[1]).filter(Boolean);
      achados.push({ nivel: m[1].length, modulo: m[2] ?? '', nomes, linha: i + 1 });
    }
  }
  return achados;
}

/** Pastas, da do arquivo até a raiz do projeto, onde um módulo Python local pode estar (e "src" de cada uma). */
function raizesDePython(dir, relDoArquivo) {
  const raizes = [];
  let atual = path.posix.dirname(relDoArquivo);
  for (;;) {
    const abs = atual === '.' ? dir : path.join(dir, ...atual.split('/'));
    raizes.push(abs, path.join(abs, 'src'));
    if (atual === '.') break;
    atual = path.posix.dirname(atual);
  }
  return raizes;
}

/** Percorre "a.b.c" a partir de uma pasta, juntando os arquivos que o import carrega (módulos, __init__.py e submódulos citados). */
function percorrerModulo(base, segmentos, nomes) {
  const arquivos = [];
  let atual = base;
  let resolveu = false;
  for (const seg of segmentos) {
    const arq = path.join(atual, `${seg}.py`);
    const pasta = path.join(atual, seg);
    if (ehArquivo(arq)) {
      arquivos.push(arq);
      return { resolveu: true, arquivos };
    }
    if (!ehDiretorio(pasta)) return { resolveu, arquivos };
    resolveu = true;
    const init = path.join(pasta, '__init__.py');
    if (ehArquivo(init)) arquivos.push(init);
    atual = pasta;
  }
  for (const n of nomes) {
    const arq = path.join(atual, `${n}.py`);
    if (ehArquivo(arq)) arquivos.push(arq);
    else if (ehArquivo(path.join(atual, n, '__init__.py'))) arquivos.push(path.join(atual, n, '__init__.py'));
  }
  return { resolveu, arquivos };
}

/**
 * Resolve um import de Python contra o próprio projeto.
 * @returns {{ local: boolean, existe: boolean, arquivos: string[] }} local: o primeiro segmento é um módulo ou pasta do projeto (então não é de terceiros);
 *   existe: só para import relativo, diz se o módulo citado existe; arquivos: os caminhos absolutos que o import carrega.
 */
export function resolverImportPython(dir, relDoArquivo, imp) {
  const segmentos = imp.modulo ? imp.modulo.split('.') : [];
  if (imp.nivel > 0) {
    let base = path.dirname(path.join(dir, ...relDoArquivo.split('/')));
    for (let k = 1; k < imp.nivel; k += 1) base = path.dirname(base);
    const r = percorrerModulo(base, segmentos, imp.nomes);
    const existe = segmentos.length === 0 ? ehDiretorio(base) : r.resolveu;
    return { local: true, existe, arquivos: r.arquivos };
  }
  let melhor = { local: false, existe: false, arquivos: [] };
  for (const raiz of raizesDePython(dir, relDoArquivo)) {
    const r = percorrerModulo(raiz, segmentos, imp.nomes);
    if (r.resolveu) {
      const novo = { local: true, existe: true, arquivos: r.arquivos };
      if (novo.arquivos.length >= melhor.arquivos.length) melhor = novo;
    }
  }
  return melhor;
}
