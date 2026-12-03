// R5: cruza o sinal textual de implementação vazia ou simulada (sinais.js) com a prova e com os testes.
// Um sinal sozinho é só uma pista. Ele vira suspeita quando o arquivo dele também tem um defeito que sobreviveu à prova
// ou nenhum teste o carrega. Função que devolve sempre o mesmo literal e cujos testes só conferem esse literal também é suspeita.
// Tudo é heurística textual: só a combinação das duas evidências sobe o nível, e cada achado cita as duas.
import path from 'node:path';
import { lerTexto } from './util.js';
import { adaptadorDoArquivo, mascarar } from './ecossistemas/index.js';
import { extrairImportsNode, extrairImportsPython, resolverImportPython, resolverRelativoNode } from './imports.js';

const TIPOS_QUE_ELEVAM = new Set(['nao-implementado', 'corpo-vazio', 'nome-suspeito']);
const ECOSSISTEMAS_COM_RESOLUCAO = new Set(['node', 'python', 'go']);
const LIMITE_DE_SINAIS_POR_ARQUIVO = 3;

const LITERAL_JS = /^(?:-?\d+(?:\.\d+)?|true|false|null|'[^'\\\n]*'|"[^"\\\n]*")$/;
const LITERAL_PY = /^(?:-?\d+(?:\.\d+)?|True|False|None|'[^'\\\n]*'|"[^"\\\n]*")$/;

const relDe = (dir, abs) => path.relative(dir, abs).split(path.sep).join('/');

function nomesDosParametros(texto, python) {
  const nomes = [];
  for (const parte of texto.split(',')) {
    const sem = parte.replace(/^\s*(?:\*\*?|\.\.\.)?/, '').split(/[=:]/)[0].trim();
    const m = /^[A-Za-z_$][\w$]*/.exec(sem);
    if (m && !(python && ['self', 'cls'].includes(m[0]))) nomes.push(m[0]);
  }
  return nomes;
}

/** Funções que só devolvem um literal e não usam os parâmetros (que existem). */
function funcoesConstantes(rel, texto, adaptador) {
  const python = adaptador.id === 'python';
  const mascarado = mascarar(texto, adaptador.lexico);
  const achados = [];
  if (!python) {
    const regras = [
      /(?<![.\w$])(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(([^()]*)\)\s*\{\s*return\s+([^;{}\n]*?)\s*;?\s*\}/dg,
      /(?<![.\w$])(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\(([^()]*)\)\s*=>\s*\{\s*return\s+([^;{}\n]*?)\s*;?\s*\}/dg,
      /(?<![.\w$])(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\(([^()]*)\)\s*=>\s*([^;{}\n]*?)\s*;?[ \t]*(?:\n|$)/dg,
    ];
    for (const re of regras) {
      for (const m of mascarado.matchAll(re)) {
        const [i0, i1] = m.indices[3];
        const literal = texto.slice(i0, i1).trim();
        if (!LITERAL_JS.test(literal)) continue;
        const params = nomesDosParametros(texto.slice(m.indices[2][0], m.indices[2][1]), false);
        if (params.length === 0) continue;
        achados.push({ nome: m[1], literal, parametros: params, linha: texto.slice(0, m.index).split('\n').length, arquivo: rel });
      }
    }
  } else {
    const linhas = mascarado.split('\n');
    const originais = texto.split('\n');
    for (let i = 0; i < linhas.length; i += 1) {
      const d = /^(\s*)(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)\s*(?:->\s*[^:]+)?:\s*$/.exec(linhas[i].replace(/\r$/, ''));
      if (!d) continue;
      let j = i + 1;
      while (j < linhas.length && linhas[j].trim() === '') j += 1;
      const r = /^(\s+)return\s+(.*?)\s*$/.exec(linhas[j] ?? '');
      if (!r || r[1].length <= d[1].length) continue;
      let k = j + 1;
      while (k < linhas.length && linhas[k].trim() === '') k += 1;
      if (k < linhas.length && linhas[k].length - linhas[k].trimStart().length > d[1].length) continue; // há mais corpo
      const literal = /^\s+return\s+(.*?)\s*\r?$/.exec(originais[j])?.[1] ?? '';
      if (!LITERAL_PY.test(literal)) continue;
      const params = nomesDosParametros(d[3], true);
      if (params.length === 0) continue;
      achados.push({ nome: d[2], literal, parametros: params, linha: i + 1, arquivo: rel });
    }
  }
  return achados;
}

const escapar = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function usosNosTestes(nome, literal, testes) {
  const usos = [];
  const reChamada = new RegExp(`(?<![\\w$.])${escapar(nome)}\\s*\\(`);
  const reLiteral = /^-?\d/.test(literal) ? new RegExp(`(?<![\\w.])${escapar(literal)}(?![\\w.])`) : null;
  for (const t of testes) {
    const linhas = t.texto.split('\n');
    for (let i = 0; i < linhas.length; i += 1) {
      const l = linhas[i];
      if (!reChamada.test(l) || /^\s*(?:\/\/|#|\*)/.test(l)) continue;
      usos.push({ arquivo: t.rel, linha: i + 1, trecho: l.trim().slice(0, 140), comLiteral: reLiteral ? reLiteral.test(l) : l.includes(literal) });
    }
  }
  return usos;
}

/**
 * @param {object} p
 * @param {string} p.dir
 * @param {string[]} p.arquivos Arquivos do projeto (relativos, já sem as pastas ignoradas).
 * @param {object[]} p.sinais Todos os sinais de sinais.js (coletarSinais), sem o limite do relatório.
 * @param {object[]} p.mutantes Defeitos da prova, com "arquivo" relativo à raiz do projeto e "resultado".
 * @param {Set<string>|null} p.foco Arquivos da alteração (com base) ou null (projeto inteiro).
 */
export function analisarPlaceholders({ dir, arquivos, sinais, mutantes, foco = null }) {
  const noFoco = (rel) => foco === null || foco.has(rel);
  const limites = [
    'Um sinal textual (código lançando "não implementado", função vazia, nome com mock ou stub) só vira suspeita quando o arquivo dele também tem um defeito introduzido que os testes não detectaram, ou nenhum teste o carrega; os marcadores TODO e FIXME sozinhos nunca sobem.',
    '"Nenhum teste o carrega" é decidido só para Node.js, Python e Go, seguindo imports relativos e locais a partir dos arquivos de teste (e, no Go, os arquivos _test.go da mesma pasta). Um teste que roda o código por outro caminho (um processo filho, por exemplo) não aparece nesse grafo: por isso um arquivo também conta como carregado se algum teste cita o caminho ou o nome dele.',
    'Dado fixado: só função com parâmetros que não os usa e devolve um literal (número, texto, booleano, nulo), com ao menos uma chamada nos testes, todas ao lado do mesmo literal. Chamadas por objeto (obj.f()) não são seguidas.',
  ];
  const achados = [];

  const testes = [];
  const codigo = [];
  for (const rel of arquivos) {
    const adaptador = adaptadorDoArquivo(rel);
    if (!adaptador) continue;
    const texto = lerTexto(path.join(dir, ...rel.split('/')));
    if (texto === null || texto.length > 2 * 1024 * 1024) continue;
    const t = texto.replace(/\r\n/g, '\n');
    (adaptador.ehArquivoDeTeste(rel) ? testes : codigo).push({ rel, texto: t, adaptador });
  }
  const haTestesDe = new Set(testes.map((t) => t.adaptador.id));

  // Grafo de imports (Node.js e Python) a partir dos testes.
  const todos = new Map([...testes, ...codigo].map((x) => [x.rel, x]));
  const dosImports = (x) => {
    const saida = [];
    if (x.adaptador.id === 'node') {
      const dirDoArquivo = path.dirname(path.join(dir, ...x.rel.split('/')));
      for (const { spec } of extrairImportsNode(x.texto, mascarar(x.texto, x.adaptador.lexico))) {
        if (!/^\.{1,2}(?:\/|$)/.test(spec)) continue;
        const r = resolverRelativoNode(dirDoArquivo, spec);
        if (r.arquivo) saida.push(relDe(dir, r.arquivo));
      }
    } else if (x.adaptador.id === 'python') {
      for (const imp of extrairImportsPython(mascarar(x.texto, x.adaptador.lexico))) {
        for (const a of resolverImportPython(dir, x.rel, imp).arquivos) saida.push(relDe(dir, a));
      }
    }
    return saida;
  };
  const carregados = new Set();
  const fila = testes.map((t) => t.rel);
  while (fila.length > 0) {
    const atual = fila.pop();
    if (carregados.has(atual)) continue;
    carregados.add(atual);
    const x = todos.get(atual);
    if (!x) continue;
    for (const alvo of dosImports(x)) if (!carregados.has(alvo)) fila.push(alvo);
  }
  const textoDosTestes = testes.map((t) => t.texto).join('\n');
  const pastasComTesteGo = new Set(testes.filter((t) => t.adaptador.id === 'go').map((t) => path.posix.dirname(t.rel)));
  const semTeste = (rel, eco) => {
    if (!ECOSSISTEMAS_COM_RESOLUCAO.has(eco) || !haTestesDe.has(eco)) return false;
    if (eco === 'go') return !pastasComTesteGo.has(path.posix.dirname(rel));
    return !carregados.has(rel) && !textoDosTestes.includes(rel) && !textoDosTestes.includes(path.posix.basename(rel));
  };

  // 1. Sinal + defeito sobrevivente, ou sinal + nenhum teste que carregue o arquivo.
  const sobreviventes = new Map();
  for (const m of mutantes ?? []) {
    if (m.resultado !== 'não detectado') continue;
    sobreviventes.set(m.arquivo, [...(sobreviventes.get(m.arquivo) ?? []), m]);
  }
  const porArquivo = new Map();
  for (const s of sinais ?? []) {
    if (!TIPOS_QUE_ELEVAM.has(s.tipo) || !noFoco(s.arquivo)) continue;
    porArquivo.set(s.arquivo, [...(porArquivo.get(s.arquivo) ?? []), s]);
  }
  for (const [rel, lista] of [...porArquivo].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const eco = adaptadorDoArquivo(rel)?.id;
    const vivos = sobreviventes.get(rel) ?? [];
    const sem = semTeste(rel, eco);
    if (vivos.length === 0 && !sem) continue;
    const primeiro = lista[0];
    achados.push({
      tipo: 'implementacao-simulada-sem-prova',
      nivel: 'suspeita',
      arquivo: rel,
      linha: primeiro.linha,
      descricao: `Sinal de implementação vazia ou simulada em "${rel}" e, no mesmo arquivo, ${vivos.length > 0 ? `${vivos.length} defeito(s) introduzido(s) que os testes não detectaram` : 'nenhum teste que o carregue'}: o sinal deixou de ser só uma pista.`,
      evidencia: [
        ...lista.slice(0, LIMITE_DE_SINAIS_POR_ARQUIVO).map((s) => `sinal ${s.tipo} em ${s.arquivo}:${s.linha}: ${s.trecho}`),
        ...vivos.slice(0, 3).map((m) => `defeito #${m.id} em ${m.arquivo}:${m.linha} (${m.troca}) sobreviveu: os testes continuaram passando`),
        ...(sem ? [`nenhum arquivo de teste carrega ${rel} por import, e nenhum cita o caminho ou o nome dele (${[...haTestesDe].join(', ')}: ${testes.length} arquivo(s) de teste conferido(s))`] : []),
      ],
    });
  }

  // 2. Dado fixado artificialmente.
  const definicoes = new Map();
  const constantes = [];
  for (const x of codigo) {
    if (!['node', 'python'].includes(x.adaptador.id)) continue;
    for (const f of funcoesConstantes(x.rel, x.texto, x.adaptador)) constantes.push(f);
    const nomesDefinidos = x.adaptador.id === 'python' ? [...x.texto.matchAll(/^\s*(?:async\s+)?def\s+(\w+)/gm)] : [...x.texto.matchAll(/(?<![.\w$])(?:function\s*\*?\s*|(?:const|let|var)\s+)([A-Za-z_$][\w$]*)/g)];
    for (const m of nomesDefinidos) definicoes.set(m[1], (definicoes.get(m[1]) ?? 0) + 1);
  }
  const vistos = new Set();
  for (const f of constantes.sort((a, b) => (a.arquivo + a.linha < b.arquivo + b.linha ? -1 : 1))) {
    if (!noFoco(f.arquivo) || (definicoes.get(f.nome) ?? 0) !== 1 || vistos.has(`${f.arquivo}:${f.nome}`)) continue;
    vistos.add(`${f.arquivo}:${f.nome}`);
    const usos = usosNosTestes(f.nome, f.literal, testes.filter((t) => t.adaptador.id === (adaptadorDoArquivo(f.arquivo)?.id)));
    if (usos.length === 0 || !usos.every((u) => u.comLiteral)) continue;
    achados.push({
      tipo: 'dado-fixado',
      nivel: 'suspeita',
      arquivo: f.arquivo,
      linha: f.linha,
      descricao: `A função "${f.nome}" tem parâmetros (${f.parametros.join(', ')}), não os usa e devolve sempre ${f.literal}; todos os testes que a chamam (${usos.length}) só conferem esse mesmo valor. Pode ser dado fixado para fazer o teste passar.`,
      evidencia: [
        `${f.arquivo}:${f.linha}: ${f.nome}(${f.parametros.join(', ')}) devolve sempre ${f.literal}`,
        ...usos.slice(0, 3).map((u) => `${u.arquivo}:${u.linha}: ${u.trecho}`),
      ],
    });
  }
  return { achados, limites };
}
