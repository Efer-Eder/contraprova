// Documentação contra implementação: o que o README promete e o projeto não tem. Só leitura de texto e do disco.
// Cada divergência é uma observação (arquivo e linha), nunca muda a decisão sozinha: um README pode citar de
// propósito um comando de outro projeto, ou um arquivo que o build gera.
import fs from 'node:fs';
import path from 'node:path';
import { git } from './git.js';
import { ehDirIgnorado, lerTexto } from './util.js';

const LIMITE_DE_ACHADOS = 30;
const RE_LEIAME = /^readme(?:\.[A-Za-z-]+)?\.(?:md|markdown)$/i;
const RE_NOME_DE_SCRIPT = /^[A-Za-z0-9][A-Za-z0-9:_.-]*$/;
const PLACEHOLDER = /^(?:path\/to\/|your[-_]|my[-_]|<)/i;
const RE_ARQUIVO_DE_CODIGO = /^[\w@.\\/-]+\.(?:[cm]?js|jsx|tsx?|py)$/;

/** O caminho (relativo à pasta do README) é ignorado pelo git ou está numa pasta de build: pode ser gerado, então não é divergência. */
function pareceGerado(dir, abs) {
  const rel = path.relative(dir, abs).split(path.sep);
  if (rel[0] === '..' || rel.some((p) => ehDirIgnorado(p))) return rel[0] !== '..';
  return git(dir, ['check-ignore', '-q', rel.join('/')]).ok;
}

function segmentosDoComando(linha) {
  const limpa = linha.replace(/^\s*(?:\$|>|PS [^>]*>)\s*/, '');
  return limpa.split(/\s*(?:&&|;|\|\|)\s*/);
}

const ehCd = (segmento) => /^cd\s+\S+/.test(segmento.trim()) || /^pushd\s+\S+/.test(segmento.trim());

function verificarScript({ scripts, temPackage, existeServerJs }, segmento) {
  const achados = [];
  if (/(?:^|\s)(?:--prefix|-C|-w|--workspaces?|--cwd)(?:\s|=|$)/.test(segmento)) return achados;
  for (const m of segmento.matchAll(/(?<![\w./-])(npm|pnpm|yarn)\s+(?:run(?:-script)?\s+|(?=(?:test|start|stop|restart)\b))([^\s;&|]+)/g)) {
    const gerenciador = m[1];
    const nome = m[2];
    if (!RE_NOME_DE_SCRIPT.test(nome)) continue;
    const ehAtalho = !/\brun(?:-script)?\s/.test(m[0]);
    if (ehAtalho && !['test', 'start', 'stop', 'restart'].includes(nome)) continue;
    if (!temPackage) {
      achados.push({ comando: `${gerenciador} ${ehAtalho ? '' : 'run '}${nome}`, nome, motivo: 'não há package.json na pasta do README' });
    } else if (!(nome in scripts)) {
      if (ehAtalho && nome === 'start' && existeServerJs) continue; // o npm roda "node server.js" por padrão
      if (ehAtalho && ['stop', 'restart'].includes(nome)) continue; // sem script, o npm só avisa; não é promessa de comando do projeto
      achados.push({ comando: `${gerenciador} ${ehAtalho ? '' : 'run '}${nome}`, nome, motivo: `o package.json não tem o script "${nome}"` });
    }
  }
  return achados;
}

function arquivoDoComando(segmento) {
  const m = /^(?:node|nodejs|python3?|py)\s+(.*)$/.exec(segmento.trim());
  if (!m) return null;
  const tokens = m[1].split(/\s+/).filter(Boolean);
  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i];
    if (/^-(?:m|c|e|p)$|^--(?:eval|print|test|input-type|watch-path)(?:=|$)/.test(t)) return null;
    if (/^(?:-r|--require|--import|--loader|--env-file|--experimental-\w+-loader)$/.test(t)) {
      i += 1;
      continue;
    }
    if (t.startsWith('-')) continue;
    return t.replace(/^["']|["']$/g, '');
  }
  return null;
}

function ligacoesDaLinha(linha) {
  const semCodigo = linha.replace(/`[^`]*`/g, (m) => ' '.repeat(m.length));
  const alvos = [];
  for (const m of semCodigo.matchAll(/!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g)) alvos.push(m[1]);
  const def = /^\s*\[[^\]]+\]:\s*<?(\S+?)>?(?:\s|$)/.exec(semCodigo);
  if (def) alvos.push(def[1]);
  return alvos;
}

/** Procura divergências entre os README da raiz e o projeto. */
export function analisarDocumentacao({ dir }) {
  const achados = [];
  const arquivosLidos = [];
  let omitidos = 0;
  const adicionar = (a) => {
    if (achados.length >= LIMITE_DE_ACHADOS) {
      omitidos += 1;
      return;
    }
    achados.push({ tipo: 'divergencia-documentacao', nivel: 'observacao', ...a });
  };

  let pj = null;
  const textoPj = lerTexto(path.join(dir, 'package.json'));
  if (textoPj !== null) {
    try {
      pj = JSON.parse(textoPj);
    } catch {
      pj = null;
    }
  }
  const contexto = {
    scripts: pj && typeof pj.scripts === 'object' && pj.scripts ? pj.scripts : {},
    temPackage: pj !== null,
    existeServerJs: fs.existsSync(path.join(dir, 'server.js')),
  };

  let entradas = [];
  try {
    entradas = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() && RE_LEIAME.test(e.name)).map((e) => e.name).sort();
  } catch {
    entradas = [];
  }
  for (const nomeDoArquivo of entradas) {
    const texto = lerTexto(path.join(dir, nomeDoArquivo));
    if (texto === null || texto.length > 1024 * 1024) continue;
    arquivosLidos.push(nomeDoArquivo);
    let cerca = null;
    let cdNoBloco = false;
    const linhas = texto.replace(/\r\n/g, '\n').split('\n');
    for (let i = 0; i < linhas.length; i += 1) {
      const linha = linhas[i];
      const n = i + 1;
      const abre = /^\s*(`{3,}|~{3,})/.exec(linha);
      if (abre) {
        if (cerca === null) {
          cerca = abre[1][0];
          cdNoBloco = false;
        } else if (abre[1][0] === cerca) {
          cerca = null;
        }
        continue;
      }
      if (cerca !== null) {
        let mudouDePasta = cdNoBloco;
        for (const seg of segmentosDoComando(linha)) {
          if (ehCd(seg)) {
            mudouDePasta = true;
            cdNoBloco = true;
            continue;
          }
          if (mudouDePasta) continue;
          for (const s of verificarScript(contexto, seg)) {
            adicionar({ arquivo: nomeDoArquivo, linha: n, descricao: `O README cita \`${s.comando}\`, mas ${s.motivo}.`, evidencia: [`${nomeDoArquivo}:${n}: ${linha.trim()}`] });
          }
          const alvo = arquivoDoComando(seg);
          if (alvo && RE_ARQUIVO_DE_CODIGO.test(alvo) && !PLACEHOLDER.test(alvo) && !/[$%{}*~<>]/.test(alvo) && !path.isAbsolute(alvo) && !/^[A-Za-z]:/.test(alvo)) {
            const abs = path.resolve(dir, alvo.replace(/\\/g, '/'));
            if (!fs.existsSync(abs) && !pareceGerado(dir, abs)) {
              adicionar({ arquivo: nomeDoArquivo, linha: n, descricao: `O README manda rodar \`${seg.trim()}\`, mas o arquivo "${alvo}" não existe no projeto.`, evidencia: [`${nomeDoArquivo}:${n}: ${linha.trim()}`] });
            }
          }
        }
        continue;
      }
      // Fora de bloco de código: comandos citados em trechos de código na linha e links.
      for (const trecho of linha.matchAll(/`([^`]+)`/g)) {
        for (const seg of segmentosDoComando(trecho[1])) {
          if (ehCd(seg)) break;
          for (const s of verificarScript(contexto, seg)) {
            adicionar({ arquivo: nomeDoArquivo, linha: n, descricao: `O README cita \`${s.comando}\`, mas ${s.motivo}.`, evidencia: [`${nomeDoArquivo}:${n}: ${linha.trim()}`] });
          }
        }
      }
      for (const bruto of ligacoesDaLinha(linha)) {
        if (/^(?:#|[A-Za-z][A-Za-z0-9+.-]*:|\/)/.test(bruto)) continue;
        let alvo = bruto.replace(/[?#].*$/, '');
        if (alvo === '') continue;
        try {
          alvo = decodeURIComponent(alvo);
        } catch {
          // fica como está
        }
        const abs = path.resolve(dir, alvo);
        if (!fs.existsSync(abs) && !pareceGerado(dir, abs)) {
          adicionar({ arquivo: nomeDoArquivo, linha: n, descricao: `O README aponta para "${bruto}", que não existe no projeto.`, evidencia: [`${nomeDoArquivo}:${n}: ${linha.trim()}`] });
        }
      }
    }
  }
  return {
    arquivosLidos,
    achados,
    omitidos,
    limites: [
      'Só os README da raiz do projeto (README*.md) são lidos; documentação em docs/ e README de subpastas não.',
      'Conferido: scripts citados como "npm run x", "npm test" ou "npm start" (e pnpm e yarn) contra o package.json; arquivos de "node x.js" e "python x.py" em blocos de código; links relativos. Nada mais da documentação é comparado com o código.',
      'Comandos depois de um "cd" no mesmo bloco, caminhos ignorados pelo git ou em pastas de build e links absolutos ou de internet não são conferidos.',
      `Só os primeiros ${LIMITE_DE_ACHADOS} achados são listados.`,
    ],
  };
}
