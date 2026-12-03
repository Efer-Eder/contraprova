import fs from 'node:fs';
import path from 'node:path';
import {
  REGRAS_DE_OPERADORES,
  RE_NAO_IMPLEMENTADO,
  RE_NOME_SUSPEITO,
  contar,
  primeiroExecutavel,
  rodarFerramenta,
} from './comum.js';
import { mascarar } from './lexico.js';

const MARCADORES = ['pyproject.toml', 'setup.py', 'requirements.txt', 'pytest.ini'];
const COMANDO_PADRAO = 'python -m pytest';

const RE_DEFINICAO = /^[ \t]*(?:async[ \t]+)?def[ \t]+test\w*/gm;
const RES_IGNORADOS = [
  /@\s*(?:pytest\s*\.\s*mark|unittest)\s*\.\s*skip\w*/g,
  /@\s*skip(?:If|Unless)?\b/g,
  /\bpytest\s*\.\s*skip\s*\(/g,
  /\bself\s*\.\s*skipTest\s*\(/g,
];
const RES_ASSERCAO = [/\bassert\w*\b/g, /\bpytest\s*\.\s*raises\b/g];

const RE_MARCADOR = /#[^\n]*(?<![\w./-])(?:TODO|FIXME|XXX|HACK)(?![\w./-])/;
const RE_DEF = /^(\s*)(?:async\s+)?def\s+\w+\s*\(.*\)\s*(?:->\s*[^:]+)?:\s*(.*)$/;

const recuo = (linha) => linha.length - linha.trimStart().length;

/** Índice da linha do def que contém a linha i (recuo menor), ou -1. */
function defQueContem(linhasMasc, i) {
  const base = recuo(linhasMasc[i]);
  for (let j = i - 1; j >= 0; j--) {
    const t = linhasMasc[j];
    if (t.trim() === '' || recuo(t) >= base) continue;
    return /^\s*(?:async\s+)?def\b/.test(t) ? j : -1;
  }
  return -1;
}

function decoradoComo(linhasMasc, i, re) {
  for (let j = i - 1; j >= 0; j--) {
    const t = linhasMasc[j].trim();
    if (t === '') continue;
    if (!t.startsWith('@')) return false;
    if (re.test(t)) return true;
  }
  return false;
}

/** Executável do Python dentro de um ambiente virtual do projeto (.venv ou venv), ou null. */
function pythonDoAmbienteVirtual(dir) {
  for (const pasta of ['.venv', 'venv']) {
    for (const rel of ['Scripts/python.exe', 'bin/python']) {
      const abs = path.join(dir, pasta, ...rel.split('/'));
      try {
        if (fs.statSync(abs).isFile()) return { abs, origem: `${pasta}/${rel}` };
      } catch {
        // tenta o próximo
      }
    }
  }
  return null;
}

const entreAspasSeHouverEspaco = (caminho) => (/\s/.test(caminho) ? `"${caminho}"` : caminho);

/** @type {import('./index.js').Adaptador} */
const python = {
  id: 'python',
  nome: 'Python',
  // Imagem oficial python:3.12-slim, lida em 2026-12-03 no Docker Hub (só o digest, como no adaptador do Node.js).
  imagemDeConteiner: 'python@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016',
  extensoes: ['.py'],
  pastasIgnoradas: ['.venv', 'venv', '__pycache__'],
  fichasDeTeste: () => ['pytest', 'unittest'],
  capacidades: { inventario: true, execucao: true, prova: true, validacaoDeSintaxe: true, sinais: true, comparacao: true },

  detectar(dir, arquivos) {
    const conjunto = new Set(arquivos);
    const marcadores = MARCADORES.filter((m) => conjunto.has(m));
    const arquivosDeTeste = arquivos.filter((a) => /(?:^|\/)(?:test_[^/]*|[^/]*_test)\.py$/.test(a));
    if (marcadores.length === 0 && arquivosDeTeste.length === 0) return null;
    return { marcadores, observacoes: [], detalhes: { marcadores, arquivosDeTeste } };
  },

  comandoDeTeste(dir, deteccao) {
    if (deteccao.detalhes.arquivosDeTeste.length > 0) {
      return { comando: COMANDO_PADRAO, origem: 'arquivos test_*.py ou *_test.py encontrados' };
    }
    return { comando: null };
  },

  /**
   * Ajuste na hora de executar: python3 quando só ele existe e, para o comando padrão, o Python do
   * ambiente virtual do projeto (.venv ou venv), se existir. O caminho absoluto só vale para esta
   * execução: o contraprova.json continua portável e a cópia da prova não leva o ambiente virtual.
   * @returns {{ comando: string, origem?: string }}
   */
  ajustarComando(comando, dir) {
    if (!/^python\s/.test(comando)) return { comando };
    if (comando === COMANDO_PADRAO) {
      const venv = pythonDoAmbienteVirtual(dir);
      if (venv) {
        return {
          comando: comando.replace(/^python/, entreAspasSeHouverEspaco(venv.abs)),
          origem: `Python do ambiente virtual do projeto (${venv.origem})`,
        };
      }
    }
    if (primeiroExecutavel(['python', 'python3']) === 'python3') {
      return { comando: comando.replace(/^python\s/, 'python3 '), origem: 'python3 (o comando "python" não existe neste ambiente)' };
    }
    return { comando };
  },

  ehArquivoDeTeste(rel) {
    const base = path.posix.basename(rel);
    if (/^test_.*\.py$/.test(base) || /_test\.py$/.test(base)) return true;
    return /(?:^|\/)(?:__tests__|tests?|testes)\//.test(rel) && base.endsWith('.py');
  },

  lexico: {
    comentarioDeLinha: ['#'],
    textosTriplos: ['"""', "'''"],
    textos: [{ delimitador: '"' }, { delimitador: "'" }],
  },

  analisarArquivoDeTeste(texto) {
    const mascarado = mascarar(texto, python.lexico);
    return {
      testes: contar(RE_DEFINICAO, mascarado),
      ignorados: RES_IGNORADOS.reduce((s, r) => s + contar(r, mascarado), 0),
      assercoes: RES_ASSERCAO.reduce((s, r) => s + contar(r, mascarado), 0),
    };
  },

  mutacoes: [
    ...REGRAS_DE_OPERADORES,
    { re: /\band\b/g, para: 'or' },
    { re: /\bor\b/g, para: 'and' },
    { re: /\bTrue\b/g, para: 'False' },
    { re: /\bFalse\b/g, para: 'True' },
  ],

  excluirDaMutacao(rel) {
    return path.posix.basename(rel) === 'conftest.py';
  },

  /**
   * Compila o arquivo sem gravar nada (nada de .pyc: um .pyc do defeito poderia ser lido no lugar
   * do arquivo restaurado). Equivale ao py_compile, sem o efeito colateral.
   */
  validarSintaxe(arquivoAbs, { env } = {}) {
    if (path.extname(arquivoAbs).toLowerCase() !== '.py') return null;
    const exe = primeiroExecutavel(['python', 'python3']);
    if (!exe) return null;
    const script = "import sys; compile(open(sys.argv[1], 'rb').read(), sys.argv[1], 'exec')";
    const r = rodarFerramenta(exe, ['-c', script, arquivoAbs], { env });
    if (r === null) return null;
    if (r.ok) return { valido: true };
    const linhas = r.saida.split('\n').map((l) => l.trim()).filter(Boolean);
    const erros = linhas.filter((l) => /(?:SyntaxError|IndentationError|TabError):/.test(l));
    return { valido: false, trecho: erros.at(-1) ?? linhas.at(-1) ?? 'erro de sintaxe' };
  },

  sinaisDeCarga: [
    /(?:^|\s)(?:SyntaxError|IndentationError|TabError):/,
    /ModuleNotFoundError/,
    /No module named/,
    /ImportError while importing/,
    /Failed to import test module/,
    /ERROR collecting/,
  ],

  sinaisDeFalhaDeAmbiente: [
    /ModuleNotFoundError/,
    /No module named/,
    /ImportError while importing/,
    /Failed to import test module/,
    /ERROR collecting/,
  ],

  /** O pytest não está instalado: a execução nem começou. */
  ferramentaAusente(saida, comando) {
    return /No module named ['"]?pytest/i.test(saida) && /pytest/.test(comando) ? 'pytest' : null;
  },

  contarTestesExecutados(saida) {
    const resumo = saida
      .split('\n')
      .filter((l) => /\b\d+ (?:passed|failed)\b/.test(l) && /\bin \d/.test(l))
      .pop();
    if (resumo) {
      const soma = [...resumo.matchAll(/\b(\d+) (passed|failed)\b/g)].reduce((s, m) => s + Number(m[1]), 0);
      return soma;
    }
    const unittest = saida.match(/^Ran (\d+) tests? in\b/m);
    if (unittest) return Number(unittest[1]);
    return null;
  },

  pastasDeFonte(dir) {
    const achadas = ['src', 'lib', 'app'].filter((p) => {
      try {
        return fs.statSync(path.join(dir, p)).isDirectory();
      } catch {
        return false;
      }
    });
    // Pacote Python com o nome do projeto: pasta na raiz com esse nome (hífen vira sublinhado) e um __init__.py.
    const nome = path.basename(path.resolve(dir)).toLowerCase().replace(/[-.\s]+/g, '_');
    try {
      const alvo = fs.readdirSync(dir, { withFileTypes: true }).find((e) => e.isDirectory() && e.name.toLowerCase() === nome);
      if (alvo && fs.existsSync(path.join(dir, alvo.name, '__init__.py')) && !achadas.includes(alvo.name)) achadas.push(alvo.name);
    } catch {
      // sem pacote
    }
    return achadas;
  },

  sinais(raw, mascarado) {
    const achados = [];
    const linhasRaw = raw.split('\n');
    const linhasMasc = mascarado.split('\n');
    const ehProtocolo = /\bProtocol\b/.test(raw);
    linhasRaw.forEach((l, i) => {
      const m = linhasMasc[i] ?? '';
      if (/\braise\b/.test(m) && RE_NAO_IMPLEMENTADO.test(l)) {
        const j = defQueContem(linhasMasc, i);
        if (j === -1 || !decoradoComo(linhasMasc, j, /abstractmethod|overload/)) achados.push({ tipo: 'nao-implementado', linha: i + 1 });
      } else if (RE_MARCADOR.test(l)) achados.push({ tipo: 'marcador', linha: i + 1 });
      else if (RE_NOME_SUSPEITO.test(l)) achados.push({ tipo: 'nome-suspeito', linha: i + 1 });
    });
    for (let i = 0; i < linhasMasc.length; i++) {
      const def = RE_DEF.exec(linhasMasc[i]);
      if (!def) continue;
      const base = def[1].length;
      const resto = def[2].trim();
      let corpo = [];
      if (resto !== '') corpo = [resto];
      else {
        for (let j = i + 1; j < linhasMasc.length; j++) {
          const t = linhasMasc[j];
          if (t.trim() === '') continue;
          if (recuo(t) <= base) break;
          corpo.push(t.trim());
        }
      }
      // O mascaramento deixa as aspas de um docstring: elas não contam como corpo.
      corpo = corpo.filter((c) => !/^(?:"{3}|'{3})\s*(?:"{3}|'{3})?$/.test(c));
      const vazio = corpo.length > 0 && corpo.every((c) => c === 'pass' || (c === '...' && !ehProtocolo));
      if (vazio && !decoradoComo(linhasMasc, i, /abstractmethod|overload/)) achados.push({ tipo: 'corpo-vazio', linha: i + 1 });
    }
    return achados;
  },

  excluirDosSinais(rel) {
    return path.posix.basename(rel) === 'conftest.py';
  },

  limitesDosSinais: [
    'Em Python só vale assinatura de def numa linha só; métodos com @abstractmethod ou @overload e arquivos que usam Protocol não contam como corpo vazio.',
  ],

  ambiente: { permitidas: ['VIRTUAL_ENV', 'CONDA_PREFIX'], definidas: { PYTHONDONTWRITEBYTECODE: '1' }, removidas: [] },
};

export default python;
