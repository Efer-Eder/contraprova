import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { ehArquivoDeTeste as ehTesteDeAlgumAdaptador, mascarar, pastasIgnoradasDosAdaptadores } from './ecossistemas/index.js';
import nodeAdaptador from './ecossistemas/node.js';
import pythonAdaptador from './ecossistemas/python.js';

// Pastas genéricas, que valem para qualquer ecossistema. As de dependências e de build próprias de
// cada ecossistema vêm dos adaptadores (campo pastasIgnoradas).
const DIRS_GENERICOS = [
  '.git',
  'dist',
  'build',
  'coverage',
  '.contraprova',
  // Pastas de dependências embutidas e saídas de build sem dono único, tratadas como dist.
  'target',
  'vendor',
];
export const DIRS_IGNORADOS = new Set([...DIRS_GENERICOS, ...pastasIgnoradasDosAdaptadores()]);

// Pastas que costumam guardar exemplos e dados de apoio, não o projeto em si.
export const DIRS_FORA_DO_INVENTARIO = new Set([...DIRS_IGNORADOS, 'fixtures', 'exemplos', 'examples']);

/**
 * Pastas de saída de build: as listadas em DIRS_IGNORADOS e também qualquer pasta cujo nome
 * começa com "dist" ou "build" sem letra em seguida (dist-server, build-tmp, dist2; não "distribuicao").
 */
export function ehDirIgnorado(nome, ignorados = DIRS_IGNORADOS) {
  return ignorados.has(nome) || /^(?:dist|build)(?![a-z])/i.test(nome);
}

/** Arquivos gerados ou empacotados: *.min.js, *.bundle.js e *.map. */
export function ehArquivoGerado(rel) {
  return /\.(?:min|bundle)\.[cm]?js$|\.map$/i.test(rel);
}

/**
 * Arquivos de ambiente que costumam guardar segredos: .env e .env.* (por exemplo .env.local).
 * Os modelos sem segredo (.env.example, .env.sample, .env.template) não entram.
 */
export function ehArquivoDeAmbiente(nome) {
  if (!/^\.env(?:\..+)?$/i.test(nome)) return false;
  return !/^\.env\.(?:example|sample|template)$/i.test(nome);
}

export function sha256(texto) {
  return createHash('sha256').update(texto).digest('hex');
}

export function ordenar(lista) {
  return [...lista].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Lista arquivos (caminhos relativos com "/"), ordem determinística, sem seguir links simbólicos. */
export function listarArquivos(raiz, ignorados = DIRS_IGNORADOS) {
  const achados = [];
  const visitar = (relDir) => {
    const abs = path.join(raiz, relDir);
    let entradas;
    try {
      entradas = fs.readdirSync(abs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entradas) {
      if (e.isSymbolicLink()) continue;
      const rel = relDir ? `${relDir}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!ehDirIgnorado(e.name, ignorados)) visitar(rel);
      } else if (e.isFile() && !ehArquivoGerado(rel)) {
        achados.push(rel);
      }
    }
  };
  visitar('');
  return ordenar(achados);
}

export function lerTexto(abs) {
  try {
    return fs.readFileSync(abs, 'utf8');
  } catch {
    return null;
  }
}

/** Arquivo de teste de algum dos ecossistemas registrados (ou só dos adaptadores informados). */
export function ehArquivoDeTeste(rel, adaptadores) {
  return ehTesteDeAlgumAdaptador(rel, adaptadores);
}

/**
 * Troca comentários e o conteúdo de textos entre aspas por espaços, preservando o tamanho e as
 * quebras de linha. Compatibilidade: o núcleo usa mascarar(texto, adaptador.lexico).
 */
export function mascararCodigo(texto, python = false) {
  return mascarar(texto, (python ? pythonAdaptador : nodeAdaptador).lexico);
}

export function contar(regex, texto) {
  const g = regex.global ? regex : new RegExp(regex.source, `${regex.flags}g`);
  return (texto.match(g) || []).length;
}

export function formatarDuracao(ms) {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
}
