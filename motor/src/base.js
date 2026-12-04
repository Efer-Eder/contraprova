// Escolha da base git do "verificar" quando a pessoa não passa --base e não há linha de base gravada.
// Só lê o repositório (rev-parse, status, merge-base): nunca faz fetch nem altera nada.
import { git } from './git.js';
import { NOME_DO_ARQUIVO } from './configuracao.js';
import { caminhosSujos, lerRepositorio } from './trava.js';

const ARQUIVOS_DO_CONTRAPROVA = new Set([NOME_DO_ARQUIVO, 'AGENTS.md', 'CLAUDE.md', '.claude/settings.json', 'contraprova-alegacao.json']);
const PASTAS_DO_CONTRAPROVA = ['.contraprova/', '.claude/skills/contraprova/', '.agents/skills/contraprova/'];

/**
 * Arquivos que o próprio "iniciar" grava (contraprova.json, saída em .contraprova/, AGENTS.md e CLAUDE.md,
 * regras e skill). Eles não contam como "mudança não commitada" para escolher a base e não são
 * a alteração que a prova deve cobrir: se contassem, rodar o "iniciar" já deixaria o "verificar" sem o que provar.
 */
export function ehArquivoDoContraprova(rel) {
  return ARQUIVOS_DO_CONTRAPROVA.has(rel) || PASTAS_DO_CONTRAPROVA.some((p) => rel.startsWith(p));
}

export const COMO_TROCAR_A_BASE = 'Para usar outra base, passe --base <ref>; para não usar nenhuma, passe --sem-base';

export function resolverCommit(dir, ref) {
  const r = git(dir, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
  return r.ok ? r.saida.trim() : null;
}

/** Branch padrão do repositório: origin/HEAD, senão main, senão master (a local primeiro, depois a de origin). */
export function detectarBranchPadrao(dir) {
  const o = git(dir, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']);
  if (o.ok && o.saida.trim() && resolverCommit(dir, `refs/remotes/${o.saida.trim()}`)) {
    const ref = o.saida.trim();
    return { ref: `refs/remotes/${ref}`, nome: ref.replace(/^origin\//, ''), origem: 'origin/HEAD' };
  }
  for (const nome of ['main', 'master']) {
    if (resolverCommit(dir, `refs/heads/${nome}`)) return { ref: `refs/heads/${nome}`, nome, origem: `branch local ${nome}` };
    if (resolverCommit(dir, `refs/remotes/origin/${nome}`)) return { ref: `refs/remotes/origin/${nome}`, nome, origem: `branch remota origin/${nome}` };
  }
  return null;
}

const semBase = (motivo) => ({
  ref: null,
  commit: null,
  regra: 'nenhuma',
  motivo,
  explicacao: `Nenhuma base: ${motivo}. A prova usa o projeto inteiro por amostra, e nenhuma comparação com uma versão anterior foi feita. Para escolher uma, passe --base <ref>`,
});

/**
 * Regras, nesta ordem, quando não há --base nem linha de base gravada:
 * (a) árvore com mudanças não commitadas: base = HEAD;
 * (b) branch atual que não é a padrão e tem commits à frente dela: base = merge-base com a branch padrão;
 * (c) senão, sem base (projeto inteiro por amostra).
 */
export function escolherBaseAutomatica(dir) {
  const repo = lerRepositorio(dir);
  if (!repo) return semBase('a pasta não está dentro de um repositório git');
  const head = resolverCommit(dir, 'HEAD');
  if (!head) return semBase('o repositório ainda não tem nenhum commit');

  const sujos = caminhosSujos(dir, repo.prefixo);
  if (sujos === null) return semBase('não foi possível ler o estado da árvore de trabalho');
  // Só os arquivos do Contraprova NÃO rastreados (nunca commitados, gravados pelo iniciar) são ignorados. Modificar ou
  // remover um arquivo de política já rastreado é mudança de verdade: a base é o HEAD e a comparação roda.
  const novos = git(dir, ['ls-files', '--others', '-z']);
  if (!novos.ok) return semBase('não foi possível listar os arquivos não rastreados');
  const naoRastreados = new Set(novos.saida.split('\0').filter(Boolean));
  const pendentes = sujos.filter((rel) => !(naoRastreados.has(rel) && ehArquivoDoContraprova(rel)));
  if (pendentes.length > 0) {
    return {
      ref: 'HEAD',
      commit: head,
      regra: 'arvore-com-mudancas',
      motivo: null,
      explicacao: `HEAD (commit ${head.slice(0, 12)}). Foi escolhida porque a árvore de trabalho tem mudanças ainda não commitadas (${pendentes.length} arquivo(s)): a alteração avaliada é só o que ainda não foi commitado. ${COMO_TROCAR_A_BASE}`,
    };
  }

  const padrao = detectarBranchPadrao(dir);
  if (!padrao) return semBase('a árvore está sem mudanças e não achei a branch padrão (origin/HEAD, main ou master)');
  const atual = git(dir, ['symbolic-ref', '--quiet', '--short', 'HEAD']);
  const nomeAtual = atual.ok ? atual.saida.trim() : null;
  if (nomeAtual && nomeAtual === padrao.nome) return semBase(`a árvore está sem mudanças e a branch atual é a padrão (${padrao.nome})`);
  const mb = git(dir, ['merge-base', 'HEAD', padrao.ref]);
  if (!mb.ok || !mb.saida.trim()) return semBase(`a branch atual não tem ancestral comum com a branch padrão (${padrao.nome})`);
  const commit = mb.saida.trim();
  if (commit === head) return semBase(`a árvore está sem mudanças e a branch atual não tem commit à frente da branch padrão (${padrao.nome})`);
  return {
    ref: commit,
    commit,
    regra: 'branch-de-recurso',
    motivo: null,
    branchPadrao: padrao.nome,
    explicacao: `merge-base com ${padrao.nome} (commit ${commit.slice(0, 12)}; ${padrao.origem}). Foi escolhida porque a branch atual${nomeAtual ? ` (${nomeAtual})` : ''} não é a padrão e tem commits à frente dela, com a árvore sem mudanças não commitadas. ${COMO_TROCAR_A_BASE}`,
  };
}
