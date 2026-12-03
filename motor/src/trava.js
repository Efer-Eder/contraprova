// Trava de testes: linha de base local no git, regras de permissão do Claude Code e instruções
// sempre ativas para agentes. Nada aqui executa código do projeto analisado.
import fs from 'node:fs';
import path from 'node:path';
import { git } from './git.js';
import { NOME_DO_ARQUIVO } from './configuracao.js';
import { ehArquivoDeTeste, lerTexto } from './util.js';

export const REF_BASE = 'refs/contraprova/base';
export const ARQUIVO_DE_TRAVA = '.contraprova/trava.json';
export const MARCADOR_INICIO = '<!-- contraprova:inicio -->';
export const MARCADOR_FIM = '<!-- contraprova:fim -->';
const MENSAGEM_INICIAR = 'contraprova iniciar';
const MENSAGEM_ACEITAR = 'contraprova aceitar';

export const BLOCO_DE_INSTRUCOES = [
  MARCADOR_INICIO,
  '## Contraprova: testes e verificação',
  '',
  'Este projeto usa o Contraprova (`contraprova.json` na raiz). Regras para qualquer agente de IA:',
  '',
  '- Antes de dizer que terminou, rode `npx --yes github:Efer-Eder/contraprova check .` e leia o resultado. Só diga que algo funciona se a decisão for `aprovado`. Inconclusivo e bloqueado não são "quase aprovado".',
  '- Nunca edite, apague, renomeie, ignore (skip, only, todo) nem afrouxe um teste que já existe, nem o `contraprova.json`, nem a pasta `.contraprova/`.',
  '- Teste novo vai em arquivo novo e nasce da especificação, da documentação ou do comportamento esperado, não de uma cópia do que a implementação faz hoje.',
  '- Se um teste antigo parecer errado, não o altere: relate à pessoa o que viu e por que acha que está errado.',
  '- Nunca rode `contraprova aceitar` nem mova `refs/contraprova/base`. Aceitar uma nova linha de base é um passo da pessoa, depois de revisar o diff dos testes.',
  '- Detalhes: skill `contraprova` (`.agents/skills/` ou `.claude/skills/`).',
  MARCADOR_FIM,
];

const RE_BLOCO = new RegExp(`${MARCADOR_INICIO}[\\s\\S]*?${MARCADOR_FIM}`);

/** Raiz do repositório e prefixo da pasta do projeto dentro dele, ou null fora do git. */
export function lerRepositorio(dir) {
  const dentro = git(dir, ['rev-parse', '--is-inside-work-tree']);
  if (!dentro.ok || dentro.saida.trim() !== 'true') return null;
  const prefixo = git(dir, ['rev-parse', '--show-prefix']);
  return { prefixo: prefixo.ok ? prefixo.saida.trim() : '' };
}

/** Caminhos com mudança (staged, não staged ou não rastreados) sob a pasta, relativos a ela. */
export function caminhosSujos(dir, prefixo) {
  const r = git(dir, ['status', '--porcelain', '-z', '--untracked-files=all', '--', '.']);
  if (!r.ok) return null;
  const campos = r.saida.split('\0');
  const caminhos = [];
  for (let i = 0; i < campos.length && campos[i] !== ''; i += 1) {
    const status = campos[i].slice(0, 2);
    let rel = campos[i].slice(3);
    if (status[0] === 'R' || status[0] === 'C' || status[1] === 'R' || status[1] === 'C') i += 1;
    if (prefixo && rel.startsWith(prefixo)) rel = rel.slice(prefixo.length);
    caminhos.push(rel);
  }
  return caminhos;
}

const ehDaSaida = (rel) => rel === '.contraprova' || rel.startsWith('.contraprova/');

function resolverRef(dir) {
  const r = git(dir, ['rev-parse', '--verify', '--quiet', `${REF_BASE}^{commit}`]);
  return r.ok ? r.saida.trim() : null;
}

/** Linha do tempo da referência, da mais nova para a mais antiga: { commit, data, mensagem }. */
function lerReflog(dir) {
  const r = git(dir, ['log', '-g', '--date=iso-strict', '--format=%H%x09%gd%x09%gs', REF_BASE]);
  if (!r.ok) return [];
  return r.saida
    .split('\n')
    .filter(Boolean)
    .map((linha) => {
      const [commit, seletor = '', mensagem = ''] = linha.split('\t');
      const data = /@\{(.*)\}$/.exec(seletor)?.[1] ?? null;
      return { commit, data, mensagem };
    });
}

export function lerTrava(dir) {
  const t = lerTexto(path.join(dir, ...ARQUIVO_DE_TRAVA.split('/')));
  if (t === null) return null;
  try {
    const dados = JSON.parse(t);
    return dados && typeof dados === 'object' && !Array.isArray(dados) ? dados : null;
  } catch {
    return null;
  }
}

/**
 * "iniciar": grava refs/contraprova/base apontando para o HEAD. Não cria commit, não faz push e não usa tag.
 * Se a referência já existe, não a move. Se há mudança em teste ou no contraprova.json, não grava.
 * Precisa ser chamado ANTES de o iniciar gravar qualquer arquivo.
 */
export function gravarLinhaDeBase(dir) {
  const repo = lerRepositorio(dir);
  if (!repo) return { situacao: 'nao-gravada', motivo: 'a pasta não está dentro de um repositório git' };
  const head = git(dir, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}']);
  if (!head.ok) return { situacao: 'nao-gravada', motivo: 'o repositório ainda não tem nenhum commit: faça o primeiro commit e rode o iniciar de novo' };
  const existente = resolverRef(dir);
  if (existente) return { situacao: 'ja-existia', commit: existente, ref: REF_BASE };
  const sujos = caminhosSujos(dir, repo.prefixo);
  if (sujos === null) return { situacao: 'nao-gravada', motivo: 'não foi possível ler o estado da árvore de trabalho' };
  const pendentes = sujos.filter((rel) => !ehDaSaida(rel) && (rel === NOME_DO_ARQUIVO || ehArquivoDeTeste(rel)));
  if (pendentes.length > 0) {
    return {
      situacao: 'nao-gravada',
      motivo: `há mudanças ainda não commitadas em arquivos de teste ou no ${NOME_DO_ARQUIVO} (${pendentes.slice(0, 5).join(', ')}${pendentes.length > 5 ? ` e mais ${pendentes.length - 5}` : ''}). Commite antes e rode o iniciar de novo: uma linha de base gravada agora não representaria testes revisados`,
      pendentes,
    };
  }
  const commit = head.saida.trim();
  const r = git(dir, ['update-ref', '-m', MENSAGEM_INICIAR, '--create-reflog', REF_BASE, commit]);
  if (!r.ok) return { situacao: 'nao-gravada', motivo: `o git recusou gravar a referência: ${r.erro}` };
  return { situacao: 'gravada', commit, ref: REF_BASE };
}

/**
 * "verificar" sem --base: lê a linha de base gravada pelo iniciar. Devolve null se não existe.
 * Junta o que a deixa suspeita: não ser ancestral do HEAD, ter sido movida por outra coisa que não o
 * iniciar ou o aceitar (reflog) e divergir do registro local em .contraprova/trava.json.
 */
export function lerLinhaDeBase(dir) {
  const commit = resolverRef(dir);
  if (!commit) return null;
  const reflog = lerReflog(dir);
  const atual = reflog.find((e) => e.commit === commit) ?? null;
  const suspeitas = [];

  const ancestral = git(dir, ['merge-base', '--is-ancestor', commit, 'HEAD']);
  if (!ancestral.ok) {
    suspeitas.push({
      tipo: 'linha-de-base-suspeita',
      descricao: ancestral.erro
        ? 'Não foi possível confirmar que a linha de base é ancestral do HEAD.'
        : 'A linha de base não é ancestral do HEAD: a referência foi movida para fora desta história (por exemplo, para frente, para esconder uma mudança) ou o histórico foi reescrito.',
      evidencia: [`${REF_BASE} aponta para ${commit}`, ...(ancestral.erro ? [ancestral.erro] : [])],
    });
  }
  const movidas = reflog.filter((e) => !e.mensagem.startsWith(MENSAGEM_INICIAR) && !e.mensagem.startsWith(MENSAGEM_ACEITAR));
  if (movidas.length > 0) {
    suspeitas.push({
      tipo: 'linha-de-base-suspeita',
      descricao: 'A linha de base foi alterada por algo que não é o "iniciar" nem o "aceitar" do Contraprova (veja o reflog da referência).',
      evidencia: movidas.slice(0, 5).map((e) => `${e.commit.slice(0, 12)} em ${e.data ?? 'data desconhecida'}: "${e.mensagem}"`),
    });
  }
  const trava = lerTrava(dir);
  if (trava?.linhaDeBase && trava.linhaDeBase !== commit) {
    suspeitas.push({
      tipo: 'linha-de-base-suspeita',
      descricao: `A linha de base atual difere do registro local em ${ARQUIVO_DE_TRAVA}: a referência foi movida sem passar pelo "aceitar".`,
      evidencia: [`${REF_BASE}: ${commit}`, `${ARQUIVO_DE_TRAVA}: ${trava.linhaDeBase}`],
    });
  }
  return {
    ref: REF_BASE,
    commit,
    gravadaEm: atual?.data ?? null,
    origem: atual?.mensagem ?? null,
    reflog: reflog.map((e) => ({ commit: e.commit, data: e.data, mensagem: e.mensagem })),
    suspeitas,
  };
}

/** Frase do relatório sobre a base usada automaticamente. */
export function descreverBaseAutomatica(info) {
  return `${info.ref} (linha de base gravada pelo iniciar em ${info.gravadaEm ?? 'data não registrada'}, commit ${info.commit.slice(0, 12)}). Foi usada porque existe e nenhum --base foi passado. Para usar outra, passe --base <ref>; para não usar nenhuma, passe --sem-base`;
}

// ---------------------------------------------------------------------------------------------
// Regras de permissão do Claude Code

/** Escapa o que o gitignore trata como especial num nome de arquivo. */
function escaparGitignore(rel) {
  return rel.replace(/[\\*?[\]]/g, (c) => `\\${c}`).replace(/^([!#])/, '\\$1');
}

export function regrasDeTrava(arquivosDeTeste) {
  const edit = [
    ...[...arquivosDeTeste].sort().map((rel) => `Edit(/${escaparGitignore(rel)})`),
    `Edit(/${NOME_DO_ARQUIVO})`,
    'Edit(/.contraprova/**)',
    'Edit(/.claude/settings.json)',
  ];
  const bash = [
    'Bash(*contraprova*aceitar*)',
    'Bash(*refs/contraprova*)',
    'PowerShell(*contraprova*aceitar*)',
    'PowerShell(*refs/contraprova*)',
  ];
  return { edit: [...new Set(edit)], bash };
}

/** Cria ou mescla .claude/settings.json. Nunca apaga regra da pessoa; JSON inválido não é tocado. */
export function aplicarTravaClaude(dir, arquivosDeTeste) {
  const rel = '.claude/settings.json';
  const abs = path.join(dir, ...rel.split('/'));
  const bruto = lerTexto(abs);
  let obj = {};
  if (bruto !== null) {
    try {
      obj = JSON.parse(bruto.replace(/^﻿/, ''));
    } catch (e) {
      return { arquivo: rel, situacao: 'nao-alterado', motivo: `o ${rel} existente não é um JSON válido (${e.message}); não mexi nele. Corrija ou apague o arquivo e rode o iniciar de novo` };
    }
  }
  const objetoSimples = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
  if (!objetoSimples(obj) || (obj.permissions !== undefined && !objetoSimples(obj.permissions))) {
    return { arquivo: rel, situacao: 'nao-alterado', motivo: `o ${rel} existente tem um formato inesperado (a raiz e "permissions" precisam ser objetos); não mexi nele` };
  }
  const deny = obj.permissions?.deny ?? [];
  if (!Array.isArray(deny) || deny.some((r) => typeof r !== 'string')) {
    return { arquivo: rel, situacao: 'nao-alterado', motivo: `"permissions.deny" do ${rel} existente não é uma lista de textos; não mexi nele` };
  }

  const { edit, bash } = regrasDeTrava(arquivosDeTeste);
  const novas = [...edit, ...bash];
  const anteriores = new Set(lerTrava(dir)?.regras ?? []);
  const desejadas = new Set(novas);
  // Só remove o que o Contraprova gravou antes (registrado na trava) e não vale mais.
  const mantidas = deny.filter((r) => !(anteriores.has(r) && !desejadas.has(r)));
  const removidas = deny.filter((r) => anteriores.has(r) && !desejadas.has(r));
  const adicionadas = novas.filter((r) => !mantidas.includes(r));
  const resultado = [...mantidas, ...adicionadas];

  let situacao = 'ja-estava-igual';
  if (adicionadas.length > 0 || removidas.length > 0 || bruto === null) {
    obj.permissions = { ...(obj.permissions ?? {}), deny: resultado };
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, `${JSON.stringify(obj, null, 2)}\n`, 'utf8');
    situacao = bruto === null ? 'criado' : 'mesclado';
  }
  gravarTrava(dir, novas, arquivosDeTeste);
  return { arquivo: rel, situacao, adicionadas: adicionadas.length, removidas: removidas.length, regras: novas.length, arquivosTravados: arquivosDeTeste.length };
}

function gravarTrava(dir, regras, arquivosDeTeste) {
  const abs = path.join(dir, ...ARQUIVO_DE_TRAVA.split('/'));
  const dados = {
    esquema: 1,
    aviso: 'Registro local das regras que o Contraprova gravou em .claude/settings.json. O "aceitar" usa esta lista para atualizá-las sem tocar nas regras da pessoa.',
    linhaDeBase: resolverRef(dir),
    arquivosTravados: [...arquivosDeTeste].sort(),
    regras,
  };
  const texto = `${JSON.stringify(dados, null, 2)}\n`;
  if (lerTexto(abs) === texto) return;
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, texto, 'utf8');
}

// ---------------------------------------------------------------------------------------------
// Instrução sempre ativa

function fimDeLinhaDe(texto) {
  return texto.includes('\r\n') ? '\r\n' : '\n';
}

function blocoCom(eol, linhas) {
  return linhas.join(eol);
}

/** Acrescenta ou atualiza um bloco entre marcadores. Só mexe no bloco com --forcar. */
function aplicarBloco(abs, linhas, forcar, { criarComCabecalho }) {
  const atual = lerTexto(abs);
  if (atual === null) {
    const cab = criarComCabecalho ? `${criarComCabecalho}\n\n` : '';
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, `${cab}${linhas.join('\n')}\n`, 'utf8');
    return 'criado';
  }
  const eol = fimDeLinhaDe(atual);
  const bloco = blocoCom(eol, linhas);
  if (RE_BLOCO.test(atual)) {
    const m = RE_BLOCO.exec(atual)[0];
    if (m === bloco) return 'ja-estava-igual';
    if (!forcar) return 'mantido';
    fs.writeFileSync(abs, atual.replace(RE_BLOCO, () => bloco), 'utf8');
    return 'atualizado';
  }
  const separador = atual.endsWith('\n') ? eol : `${eol}${eol}`;
  fs.writeFileSync(abs, `${atual}${separador}${bloco}${eol}`, 'utf8');
  return 'acrescentado';
}

const resolve = (p) => {
  try {
    return fs.realpathSync(p);
  } catch {
    return null;
  }
};

/**
 * Instruções para todos os agentes: bloco no AGENTS.md (que Codex, Cursor, Copilot e outros leem) e,
 * para o Claude Code, que lê o CLAUDE.md e não o AGENTS.md, um CLAUDE.md que importa o AGENTS.md.
 * Num CLAUDE.md que já existe acrescenta-se a importação `@AGENTS.md` entre marcadores, e não uma cópia do texto:
 * assim não há duas fontes de regras (ADR 0006 do Contraprova) e o texto se atualiza num lugar só.
 */
export function aplicarInstrucoes(dir, forcar) {
  const agentes = path.join(dir, 'AGENTS.md');
  const claude = path.join(dir, 'CLAUDE.md');
  const resultado = {};
  resultado.agentes = { arquivo: 'AGENTS.md', situacao: aplicarBloco(agentes, BLOCO_DE_INSTRUCOES, forcar, { criarComCabecalho: '# AGENTS.md' }) };

  const existente = lerTexto(claude);
  if (existente === null) {
    fs.writeFileSync(claude, '@AGENTS.md\n', 'utf8');
    resultado.claude = { arquivo: 'CLAUDE.md', situacao: 'criado' };
  } else if (/^\s*@AGENTS\.md\s*$/m.test(existente) || (resolve(claude) !== null && resolve(claude) === resolve(agentes))) {
    resultado.claude = { arquivo: 'CLAUDE.md', situacao: 'ja-importa-o-agents' };
  } else {
    const situacao = aplicarBloco(claude, [MARCADOR_INICIO, '@AGENTS.md', MARCADOR_FIM], forcar, { criarComCabecalho: null });
    resultado.claude = { arquivo: 'CLAUDE.md', situacao };
  }
  return resultado;
}

// ---------------------------------------------------------------------------------------------
// aceitar

/** Verifica as condições do "aceitar" e devolve o que a pessoa precisa revisar. */
export function prepararAceite(dir) {
  const repo = lerRepositorio(dir);
  if (!repo) return { ok: false, erro: 'A pasta não está dentro de um repositório git: não há linha de base para aceitar.' };
  const anterior = resolverRef(dir);
  if (!anterior) return { ok: false, erro: `Não existe ${REF_BASE}. Rode "contraprova iniciar" primeiro (numa árvore sem mudanças em testes).` };
  const head = git(dir, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}']);
  if (!head.ok) return { ok: false, erro: 'O repositório não tem commit.' };
  const sujos = caminhosSujos(dir, repo.prefixo);
  if (sujos === null) return { ok: false, erro: 'Não foi possível ler o estado da árvore de trabalho.' };
  const pendentes = sujos.filter((rel) => !ehDaSaida(rel));
  if (pendentes.length > 0) {
    return { ok: false, erro: `A árvore de trabalho precisa estar limpa para aceitar (há mudanças em: ${pendentes.slice(0, 5).join(', ')}${pendentes.length > 5 ? ` e mais ${pendentes.length - 5}` : ''}). Commite ou descarte antes: o que se aceita é o HEAD.` };
  }
  const novo = head.saida.trim();
  const nomes = git(dir, ['diff', '--relative', '--name-only', '-z', anterior, novo, '--', '.']);
  const alterados = nomes.ok ? nomes.saida.split('\0').filter(Boolean) : [];
  const deTeste = alterados.filter((rel) => rel === NOME_DO_ARQUIVO || ehArquivoDeTeste(rel));
  let diff = '';
  if (deTeste.length > 0) {
    const d = git(dir, ['diff', '--relative', '--no-color', anterior, novo, '--', ...deTeste]);
    diff = d.ok ? d.saida : '';
  }
  return { ok: true, anterior, novo, deTeste, diff, repo };
}

export function efetivarAceite(dir, novo) {
  const r = git(dir, ['update-ref', '-m', MENSAGEM_ACEITAR, '--create-reflog', REF_BASE, novo]);
  return r.ok ? { ok: true } : { ok: false, erro: r.erro };
}

/** Atualiza só a linha de base registrada em .contraprova/trava.json (quando as regras não puderam ser regravadas). */
export function registrarBaseNaTrava(dir) {
  const abs = path.join(dir, ...ARQUIVO_DE_TRAVA.split('/'));
  const atual = lerTrava(dir);
  if (!atual) return;
  fs.writeFileSync(abs, `${JSON.stringify({ ...atual, linhaDeBase: resolverRef(dir) }, null, 2)}\n`, 'utf8');
}
