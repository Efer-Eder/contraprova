import path from 'node:path';
import {
  RE_MARCADOR_ESTILO_C,
  RE_NAO_IMPLEMENTADO,
  RE_NOME_SUSPEITO,
  contar,
  rodarFerramenta,
} from './comum.js';
import { mascarar } from './lexico.js';

const COMANDO_PADRAO = 'go test -v ./...';

const RE_DEFINICAO = /^[ \t]*func[ \t]+Test\w*[ \t]*\([ \t]*\w+[ \t]+\*testing\.T[ \t]*\)/gm;
const RES_IGNORADOS = [/\b\w+\s*\.\s*Skip(?:f|Now)?\s*\(/g];
const RES_ASSERCAO = [
  /\b\w+\s*\.\s*(?:Errorf?|Fatalf?|Fail|FailNow)\s*\(/g,
  /\bassert\s*\./g,
  /\brequire\s*\./g,
];

// Função ou método com o corpo vazio na mesma linha: func f() {} ou func (x T) m() {}.
const RE_FUNCAO_VAZIA = /^\s*func\s+(?:\([^)]*\)\s*)?\w+\s*(?:\[[^\]]*\])?\([^)]*\)[^{;\n]*\{\s*\}/;
const RE_PANIC_DE_PENDENCIA = /\bpanic\s*\(\s*(?:"|`)\s*(?:TODO|FIXME)/i;

/** @type {import('./index.js').Adaptador} */
const go = {
  id: 'go',
  nome: 'Go',
  // Imagem oficial golang:1.23-bookworm, lida em 2026-12-03 no Docker Hub (só o digest, como no adaptador do Node.js).
  imagemDeConteiner: 'golang@sha256:167053a2bb901972bf2c1611f8f52c44d5fe7e762e5cab213708d82c421614db',
  extensoes: ['.go'],
  // vendor já é uma pasta genérica do núcleo; testdata não é ignorada no inventário, só fora da mutação.
  pastasIgnoradas: [],
  fichasDeTeste: () => ['go test'],
  capacidades: { inventario: true, execucao: true, prova: true, validacaoDeSintaxe: true, sinais: true, comparacao: true },

  detectar(dir, arquivos) {
    const conjunto = new Set(arquivos);
    const marcadores = ['go.mod', 'go.work'].filter((m) => conjunto.has(m));
    const arquivosDeTeste = arquivos.filter((a) => /_test\.go$/.test(a));
    if (marcadores.length === 0 && arquivosDeTeste.length === 0) return null;
    return { marcadores, observacoes: [], detalhes: { marcadores, arquivosDeTeste } };
  },

  comandoDeTeste(dir, deteccao) {
    if (deteccao.detalhes.arquivosDeTeste.length > 0) {
      return { comando: COMANDO_PADRAO, origem: 'arquivos *_test.go encontrados' };
    }
    return { comando: null, observacao: 'Projeto Go sem arquivos *_test.go: não há comando de teste.' };
  },

  ehArquivoDeTeste(rel) {
    return /_test\.go$/.test(path.posix.basename(rel));
  },

  lexico: {
    comentarioDeLinha: ['//'],
    comentarioDeBloco: [['/*', '*/']],
    textos: [
      { delimitador: '"' },
      { delimitador: "'" },
      // Texto bruto: pode atravessar linhas e a barra invertida não escapa nada.
      { delimitador: '`', multilinha: true, escape: false },
    ],
  },

  analisarArquivoDeTeste(texto) {
    const mascarado = mascarar(texto, go.lexico);
    return {
      testes: contar(RE_DEFINICAO, mascarado),
      ignorados: RES_IGNORADOS.reduce((s, r) => s + contar(r, mascarado), 0),
      assercoes: RES_ASSERCAO.reduce((s, r) => s + contar(r, mascarado), 0),
    };
  },

  mutacoes: [
    { re: /(?<![=!<>:])==(?!=)/g, para: '!=' },
    { re: /(?<![!=])!=(?!=)/g, para: '==' },
    { re: / < /g, para: ' >= ' },
    { re: / >= /g, para: ' < ' },
    { re: / > /g, para: ' <= ' },
    { re: / <= /g, para: ' > ' },
    { re: /&&/g, para: '||' },
    { re: /\|\|/g, para: '&&' },
    { re: /\btrue\b/g, para: 'false' },
    { re: /\bfalse\b/g, para: 'true' },
    // Só o operador binário com espaços dos dois lados: não pega ++, --, += nem -=.
    { re: / \+ /g, para: ' - ' },
    { re: / - /g, para: ' + ' },
  ],

  excluirDaMutacao(rel) {
    return /(?:^|\/)testdata\//.test(rel) || /\.pb\.go$|_gen\.go$|(?:^|\/)zz_generated[^/]*\.go$/.test(rel);
  },

  /** gofmt -e lista todos os erros de sintaxe e sai com código diferente de zero se houver algum. */
  validarSintaxe(arquivoAbs, { env } = {}) {
    if (path.extname(arquivoAbs).toLowerCase() !== '.go') return null;
    const r = rodarFerramenta('gofmt', ['-e', '-l', arquivoAbs], { env });
    if (r === null) return null;
    if (r.ok) return { valido: true };
    const linhas = r.saida.split('\n').map((l) => l.trim()).filter(Boolean);
    return { valido: false, trecho: linhas[0] ?? 'erro de sintaxe' };
  },

  sinaisDeCarga: [
    /syntax error/,
    /undefined:/,
    /cannot use/,
    /declared and not used/,
    /imported and not used/,
    /\[build failed\]/,
    /\[setup failed\]/,
  ],

  sinaisDeFalhaDeAmbiente: [
    /go: cannot find main module/,
    /does not contain main module or its selected dependencies/,
    /go\.mod file not found/,
    /no required module provides package/,
    /missing go\.sum entry/,
    /go: command not found/,
    /'go' is not recognized|"go" não é reconhecido|go.*não reconhecido como um comando/i,
  ],

  contarTestesExecutados(saida) {
    const n = (saida.match(/^=== RUN\s/gm) ?? []).length;
    if (n > 0) return n;
    // Sem nenhum "=== RUN": se o go test terminou o pacote (ok ou "no test files"), foram zero testes.
    return /\[no test files\]|\[no tests to run\]|^ok\s/m.test(saida) ? 0 : null;
  },

  pastasDeFonte() {
    // O projeto inteiro (vendor é pasta genérica do núcleo e testdata fica fora da mutação).
    return ['.'];
  },

  sinais(raw, mascarado) {
    const achados = [];
    const linhasRaw = raw.split('\n');
    const linhasMasc = mascarado.split('\n');
    linhasRaw.forEach((l, i) => {
      const m = linhasMasc[i] ?? '';
      if (/\bpanic\s*\(/.test(m) && (RE_NAO_IMPLEMENTADO.test(l) || RE_PANIC_DE_PENDENCIA.test(l))) {
        achados.push({ tipo: 'nao-implementado', linha: i + 1 });
      } else if (RE_MARCADOR_ESTILO_C.test(l)) achados.push({ tipo: 'marcador', linha: i + 1 });
      else if (RE_NOME_SUSPEITO.test(l)) achados.push({ tipo: 'nome-suspeito', linha: i + 1 });
      if (RE_FUNCAO_VAZIA.test(m)) achados.push({ tipo: 'corpo-vazio', linha: i + 1 });
    });
    return achados;
  },

  limitesDosSinais: [
    'Em Go só conta função ou método com o corpo vazio na mesma linha; métodos vazios que só cumprem uma interface (mocks e stubs) geram falso positivo.',
  ],

  ambiente: {
    permitidas: ['GOPATH', 'GOROOT', 'GOCACHE', 'GOMODCACHE', 'GOTOOLCHAIN'],
    definidas: {},
    removidas: [],
  },
};

export default go;
