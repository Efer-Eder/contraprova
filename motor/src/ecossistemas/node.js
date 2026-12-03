import fs from 'node:fs';
import path from 'node:path';
import {
  REGRAS_DE_OPERADORES,
  RE_MARCADOR_ESTILO_C,
  RE_NAO_IMPLEMENTADO,
  contar,
  lerJson,
  linhaDe,
  rodarFerramenta,
  temNomeSuspeitoEmJs,
} from './comum.js';
import { mascarar } from './lexico.js';

const PLACEHOLDER_NPM = /no test specified/i;

const RE_DEFINICAO = /(?<![.\w$])(?:test|it)\s*(?:\.\s*(?:skip|only|todo)\s*)?\(|(?<![.\w$])(?:xit|xtest)\s*\(/g;
const RES_IGNORADOS = [
  /\b(?:test|it|describe|suite)\s*\.\s*(?:skip|todo|only)\b/g,
  /\b(?:xit|xtest|xdescribe)\s*\(/g,
  /\bt\s*\.\s*(?:skip|todo)\s*\(/g,
  /\bskip\s*:\s*(?:true|['"`])/g,
];
const RES_ASSERCAO = [
  /\bassert\s*[.(]/g,
  /\bassert\w+\s*\(/g,
  /\bexpect\s*\(/g,
  /\.\s*should\b|\bshould\s*\./g,
  /\bt\s*\.\s*(?:is|not|true|false|truthy|falsy|deepEqual|equal|notEqual|throws|rejects|assert|ok|same|regex)\s*\(/g,
];

const RE_FUNCAO_VAZIA = /\bexport\s+(?:default\s+)?(?:async\s+)?function\s*\*?\s*[\w$]*\s*(?:<[^>]*>)?\s*\([^)]*\)\s*(?::\s*[^{;=]+?)?\s*\{\s*\}/g;
const RE_ARROW_VAZIA = /\bexport\s+const\s+[\w$]+\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|[\w$]+)\s*(?::\s*[^=>{]+)?=>\s*\{\s*\}/g;

const EXTENSOES = ['.js', '.mjs', '.cjs', '.ts', '.jsx', '.tsx'];
const EXTENSOES_COM_VERIFICACAO = ['.js', '.mjs', '.cjs'];

/** @type {import('./index.js').Adaptador} */
const node = {
  id: 'node',
  nome: 'Node.js',
  // Imagem oficial node:22-bookworm-slim, lida em 2026-12-03 no Docker Hub. Só o digest: com tag e digest o Docker não a acha localmente.
  imagemDeConteiner: 'node@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb',
  extensoes: EXTENSOES,
  pastasIgnoradas: ['node_modules', '.next', '.nuxt', '.svelte-kit', '.turbo', '.output', '.parcel-cache'],
  fichasDeTeste: (deteccao) => [
    'npm test',
    'npm run test',
    'npm t ',
    'yarn test',
    'pnpm test',
    'node --test',
    ...(deteccao?.detalhes?.scriptDeTeste ? [deteccao.detalhes.scriptDeTeste] : []),
  ],
  capacidades: { inventario: true, execucao: true, prova: true, validacaoDeSintaxe: true, sinais: true, comparacao: true },

  detectar(dir) {
    const pj = lerJson(path.join(dir, 'package.json'));
    if (!pj.existe) return null;
    const detalhes = { temPackageJson: true, scriptDeTeste: null, placeholder: false };
    const observacoes = [];
    if (pj.invalido) {
      observacoes.push('O package.json existe, mas não é um JSON válido.');
    } else {
      const s = pj.dados?.scripts?.test;
      if (typeof s === 'string') {
        detalhes.scriptDeTeste = s;
        detalhes.placeholder = PLACEHOLDER_NPM.test(s);
      }
      if (pj.dados && typeof pj.dados === 'object' && pj.dados.workspaces) detalhes.workspaces = pj.dados.workspaces;
    }
    return { marcadores: ['package.json'], observacoes, detalhes };
  },

  comandoDeTeste(dir, deteccao) {
    const { scriptDeTeste, placeholder } = deteccao.detalhes;
    if (scriptDeTeste && !placeholder) {
      return { comando: 'npm test', origem: `scripts.test do package.json: ${scriptDeTeste}` };
    }
    if (placeholder) {
      return {
        comando: null,
        observacao: 'O script de teste do package.json é o texto padrão do npm ("no test specified"): isso conta como ausência de testes.',
      };
    }
    return { comando: null, observacao: 'O package.json não define scripts.test.' };
  },

  ehArquivoDeTeste(rel) {
    const base = path.posix.basename(rel);
    if (/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(base)) return true;
    if (/(?:^|\/)(?:__tests__|tests?|testes)\//.test(rel) && /\.(?:js|mjs|cjs|ts|jsx|tsx)$/.test(base)) return true;
    return false;
  },

  lexico: {
    comentarioDeLinha: ['//'],
    comentarioDeBloco: [['/*', '*/']],
    textos: [
      { delimitador: '"' },
      { delimitador: "'" },
      { delimitador: '`', multilinha: true },
    ],
  },

  analisarArquivoDeTeste(texto) {
    const mascarado = mascarar(texto, node.lexico);
    return {
      testes: contar(RE_DEFINICAO, mascarado),
      ignorados: RES_IGNORADOS.reduce((s, r) => s + contar(r, mascarado), 0),
      assercoes: RES_ASSERCAO.reduce((s, r) => s + contar(r, mascarado), 0),
    };
  },

  mutacoes: [
    ...REGRAS_DE_OPERADORES,
    { re: /&&/g, para: '||' },
    { re: /\|\|/g, para: '&&' },
    { re: /\btrue\b/g, para: 'false' },
    { re: /\bfalse\b/g, para: 'true' },
  ],

  excluirDaMutacao(rel) {
    const base = path.posix.basename(rel);
    return /\.d\.ts$|\.min\.js$|\.bundle\.js$|\.config\.[cm]?[jt]s$/.test(base);
  },

  validarSintaxe(arquivoAbs, { env } = {}) {
    if (!EXTENSOES_COM_VERIFICACAO.includes(path.extname(arquivoAbs).toLowerCase())) return null;
    const r = rodarFerramenta(process.execPath, ['--check', arquivoAbs], { env });
    if (r === null) return null;
    if (r.ok) return { valido: true };
    const linhas = r.saida.split('\n').map((l) => l.trim()).filter(Boolean);
    return { valido: false, trecho: linhas.find((l) => /SyntaxError/.test(l)) ?? linhas[0] ?? 'erro de sintaxe' };
  },

  sinaisDeCarga: [
    /(?:^|[\s#])(?:Uncaught\s+)?SyntaxError:/,
    /Cannot find package/,
    /Cannot find module/,
    /error TS\d+:/,
    /ERR_MODULE_NOT_FOUND/,
  ],

  sinaisDeFalhaDeAmbiente: [/Cannot find package/, /Cannot find module/, /ERR_MODULE_NOT_FOUND/],

  contarTestesExecutados(saida) {
    // node:test e TAP: "# tests N" ou "ℹ tests N".
    const nativo = saida.match(/(?:^|\n)\s*(?:\S |# )tests (\d+)/);
    if (nativo) return Number(nativo[1]);
    // jest: "Tests:       1 failed, 2 passed, 3 total".
    const jest = saida.match(/^\s*Tests:\s.*?(\d+) total\b/m);
    if (jest) return Number(jest[1]);
    // vitest: "Tests  1 failed | 2 passed (3)".
    const vitest = saida.match(/^\s*Tests\s{2,}.*\((\d+)\)\s*$/m);
    if (vitest) return Number(vitest[1]);
    return null;
  },

  pastasDeFonte(dir) {
    return ['src', 'lib', 'app'].filter((p) => {
      try {
        return fs.statSync(path.join(dir, p)).isDirectory();
      } catch {
        return false;
      }
    });
  },

  sinais(raw, mascarado) {
    const achados = [];
    const linhasRaw = raw.split('\n');
    const linhasMasc = mascarado.split('\n');
    linhasRaw.forEach((l, i) => {
      const m = linhasMasc[i] ?? '';
      if (/\bthrow\b/.test(m) && RE_NAO_IMPLEMENTADO.test(l)) achados.push({ tipo: 'nao-implementado', linha: i + 1 });
      else if (RE_MARCADOR_ESTILO_C.test(l)) achados.push({ tipo: 'marcador', linha: i + 1 });
      else if (temNomeSuspeitoEmJs(l)) achados.push({ tipo: 'nome-suspeito', linha: i + 1 });
    });
    for (const re of [RE_FUNCAO_VAZIA, RE_ARROW_VAZIA]) {
      for (const r of mascarado.matchAll(re)) achados.push({ tipo: 'corpo-vazio', linha: linhaDe(mascarado, r.index) });
    }
    return achados;
  },

  excluirDosSinais(rel) {
    return /\.min\.[cm]?js$|\.d\.ts$/.test(rel);
  },

  limitesDosSinais: ['Funções JavaScript vazias só contam quando exportadas.'],

  /** Liga o node_modules do projeto original à cópia da prova (a cópia não o leva). Devolve as ligações criadas, para remover antes de apagar a cópia. */
  prepararCopia(origem, copia) {
    const original = path.join(origem, 'node_modules');
    if (!fs.existsSync(original)) return [];
    const alvo = path.join(copia, 'node_modules');
    fs.symlinkSync(fs.realpathSync(original), alvo, process.platform === 'win32' ? 'junction' : 'dir');
    return [alvo];
  },

  ambiente: { permitidas: [], definidas: { NPM_CONFIG_UPDATE_NOTIFIER: 'false' }, removidas: ['NODE_TEST_CONTEXT'] },
};

export default node;
