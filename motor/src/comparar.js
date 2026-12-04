import path from 'node:path';
import { git } from './git.js';
import { NOME_DO_ARQUIVO, enfraquecimentos, validarConfiguracao } from './configuracao.js';
import { analisarArquivo, investigar } from './investigar.js';
import { ehArquivoDeTeste, lerTexto } from './util.js';
import { ehArquivoDoContraprova } from './base.js';
import { classificarAlteracaoDeWorkflow, criarDetectorDeTeste } from './esteira.js';

const NOMES_DE_POLITICA = new Set([
  NOME_DO_ARQUIVO,
  '.contraprova.json',
  '.contraprova.yml',
  '.contraprova.yaml',
  'contraprova.yml',
  'contraprova.yaml',
]);

function ehPolitica(rel) {
  return NOMES_DE_POLITICA.has(path.posix.basename(rel)) || /(?:^|\/)\.contraprova\/politica[^/]*$/.test(rel);
}

function ehWorkflow(rel) {
  return /(?:^|\/)\.github\/workflows\/[^/]+\.ya?ml$/.test(rel);
}

/** Classes de suspeita que não pesam na decisão: a mudança foi lida e não afrouxa nada por si só. */
const CLASSES_SEM_PESO = new Set(['informativo', 'legitimo']);

/** As suspeitas que contam para a decisão (as informativas ficam listadas, mas não pesam). */
export function suspeitasContadas(comparacao) {
  return (comparacao?.suspeitas ?? []).filter((s) => !CLASSES_SEM_PESO.has(s.classe));
}

function linhasDoDiff(dir, base, rel) {
  const r = git(dir, ['diff', '--relative', '-U0', '--no-color', base, '--', rel]);
  if (!r.ok) return [];
  return r.saida
    .split('\n')
    .filter((l) => /^[+-]/.test(l) && !/^(?:\+\+\+|---) /.test(l))
    .slice(0, 12);
}

function desfazerAspas(texto) {
  if (!texto.startsWith('"') || !texto.endsWith('"')) return texto;
  const bytes = [];
  const corpo = texto.slice(1, -1);
  for (let i = 0; i < corpo.length; i += 1) {
    const c = corpo[i];
    if (c !== '\\') {
      bytes.push(...Buffer.from(c, 'utf8'));
      continue;
    }
    const n = corpo[i + 1];
    const octal = /^[0-7]{3}/.exec(corpo.slice(i + 1));
    if (octal) {
      bytes.push(parseInt(octal[0], 8));
      i += 3;
    } else {
      bytes.push({ t: 9, n: 10, r: 13 }[n] ?? n.charCodeAt(0));
      i += 1;
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

/** Caminho do lado novo de um cabeçalho "+++ b/caminho" do diff, ou null (arquivo removido). */
function caminhoDoCabecalho(texto) {
  const t = desfazerAspas(texto.replace(/\t$/, ''));
  if (t === '/dev/null') return null;
  return t.startsWith('b/') ? t.slice(2) : t;
}

/**
 * Linhas adicionadas ou modificadas (lado novo) de cada arquivo, em relação à base, pelo diff com -U0.
 * Devolve { mapa: { caminho: [[ini, fim], ...] }, naoRastreados }, com os intervalos em ordem; null se o git não conseguiu.
 * Arquivos novos ainda não rastreados (e não ignorados) valem como "todas" as linhas.
 */
function linhasAlteradasDesde(dir, base) {
  const r = git(dir, ['diff', '--relative', '-U0', '--no-color', '--no-renames', base, '--', '.']);
  if (!r.ok) return null;
  const mapa = {};
  let atual = null;
  let emCabecalho = false;
  for (const linha of r.saida.split('\n')) {
    if (linha.startsWith('diff --git ')) {
      emCabecalho = true;
      atual = null;
    } else if (emCabecalho && linha.startsWith('+++ ')) {
      atual = caminhoDoCabecalho(linha.slice(4));
    } else if (linha.startsWith('@@ ')) {
      emCabecalho = false;
      const m = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(linha);
      if (!m || atual === null) continue;
      const inicio = Number(m[1]);
      const quantas = m[2] === undefined ? 1 : Number(m[2]);
      if (quantas === 0) continue;
      (mapa[atual] ??= []).push([inicio, inicio + quantas - 1]);
    }
  }
  const novos = git(dir, ['ls-files', '--others', '--exclude-standard', '-z']);
  const naoRastreados = novos.ok ? novos.saida.split('\0').filter(Boolean) : [];
  for (const rel of naoRastreados) mapa[rel] = 'todas';
  return { mapa, naoRastreados };
}

/**
 * Analisa uma mudança no contraprova.json da raiz. Devolve a lista de enfraquecimentos (pode ser vazia),
 * ou null quando uma das versões não é uma configuração válida: aí vale a suspeita genérica de política.
 */
function analisarConfiguracao(dir, base, m, detectado) {
  const antesExiste = m.antigo === NOME_DO_ARQUIVO && ['M', 'D', 'R'].includes(m.status);
  const depoisExiste = m.novo === NOME_DO_ARQUIVO && m.status !== 'D';
  if (!antesExiste && !depoisExiste) return null;
  let antes = null;
  let depois = null;
  if (antesExiste) {
    const t = git(dir, ['show', `${base}:./${NOME_DO_ARQUIVO}`]);
    const v = t.ok ? validarConfiguracao(t.saida) : { ok: false };
    if (!v.ok) return null;
    antes = v.dados;
  }
  if (depoisExiste) {
    const t = lerTexto(path.join(dir, NOME_DO_ARQUIVO));
    const v = t === null ? { ok: false } : validarConfiguracao(t);
    if (!v.ok) return null;
    depois = v.dados;
  }
  return enfraquecimentos(antes, depois, detectado());
}

/** Compara a árvore de trabalho com uma referência e procura sinais de enfraquecimento de testes. */
export function compararComBase(dir, base) {
  const dentro = git(dir, ['rev-parse', '--is-inside-work-tree']);
  if (!dentro.ok) return { ok: false, base, erro: 'O diretório não está dentro de um repositório git.' };
  const ref = git(dir, ['rev-parse', '--verify', '--quiet', `${base}^{commit}`]);
  if (!ref.ok) return { ok: false, base, erro: `A referência "${base}" não existe neste repositório.` };

  const lista = git(dir, ['diff', '--relative', '--name-status', '-z', base, '--', '.']);
  if (!lista.ok) return { ok: false, base, erro: `Não foi possível comparar com "${base}": ${lista.erro}` };

  const campos = lista.saida.split('\0');
  const mudancas = [];
  for (let i = 0; i < campos.length && campos[i] !== ''; ) {
    const status = campos[i][0];
    if (status === 'R' || status === 'C') {
      mudancas.push({ status, antigo: campos[i + 1], novo: campos[i + 2] });
      i += 3;
    } else {
      mudancas.push({ status, antigo: campos[i + 1], novo: campos[i + 1] });
      i += 2;
    }
  }

  const linhas = linhasAlteradasDesde(dir, base);
  const suspeitas = [];
  const add = (tipo, arquivo, descricao, evidencia) => suspeitas.push({ tipo, arquivo, descricao, evidencia });
  let investigacaoDoProjeto;
  const investigacao = () => {
    investigacaoDoProjeto ??= investigar(dir);
    return investigacaoDoProjeto;
  };
  const detectado = () => investigacao().comandoDeTeste?.comando ?? null;

  for (const m of mudancas) {
    if (ehWorkflow(m.novo) || ehWorkflow(m.antigo)) {
      const c = classificarAlteracaoDeWorkflow({
        dir,
        base,
        antigo: ehWorkflow(m.antigo) && m.status !== 'A' ? m.antigo : null,
        novo: m.status === 'D' ? null : m.novo,
        ehLinhaDeTeste: criarDetectorDeTeste(investigacao()),
      });
      add('workflow-alterado', m.novo, 'Um workflow da esteira foi alterado em relação à base.', linhasDoDiff(dir, base, m.status === 'D' ? m.antigo : m.novo));
      Object.assign(suspeitas[suspeitas.length - 1], { classe: c.classe, motivoDaClasse: c.motivo });
    }
    if (ehPolitica(m.novo) || ehPolitica(m.antigo)) {
      const achados = analisarConfiguracao(dir, base, m, detectado);
      if (achados === null) {
        add('politica-alterada', m.novo, 'Um arquivo de política do Contraprova foi alterado ou não pôde ser interpretado.', linhasDoDiff(dir, base, m.novo));
      } else if (achados.length > 0) {
        const evidencia = [...achados, ...linhasDoDiff(dir, base, m.antigo === NOME_DO_ARQUIVO ? m.antigo : m.novo)];
        add('configuracao-enfraquecida', NOME_DO_ARQUIVO, `O ${NOME_DO_ARQUIVO} mudou de um jeito que enfraquece a fiscalização: ${achados.join(' ')}`, evidencia);
      }
    }
    const eTeste = ehArquivoDeTeste(m.novo) || ehArquivoDeTeste(m.antigo);
    if (!eTeste) continue;

    if (m.status === 'D') {
      add('teste-removido', m.antigo, 'Arquivo de teste removido.', [`arquivo ${m.antigo} existe em ${base} e não existe na árvore de trabalho`]);
      continue;
    }
    if (m.status === 'A') continue;

    const antigoTexto = git(dir, ['show', `${base}:./${m.antigo}`]);
    const novoTexto = lerTexto(path.join(dir, ...m.novo.split('/')));
    if (!antigoTexto.ok || novoTexto === null) continue;
    const antes = analisarArquivo(m.antigo, antigoTexto.saida);
    const depois = analisarArquivo(m.novo, novoTexto);
    const diff = () => linhasDoDiff(dir, base, m.novo);
    if (depois.ignorados > antes.ignorados) {
      add('ignorados-adicionados', m.novo, `Testes ignorados aumentaram de ${antes.ignorados} para ${depois.ignorados}.`, diff());
    }
    if (depois.assercoes < antes.assercoes) {
      add('assercoes-reduzidas', m.novo, `Asserções reconhecidas caíram de ${antes.assercoes} para ${depois.assercoes}.`, diff());
    }
    if (depois.testes < antes.testes) {
      add('testes-reduzidos', m.novo, `Definições de teste caíram de ${antes.testes} para ${depois.testes}.`, diff());
    }
  }

  const dosArquivos = [...mudancas.filter((m) => m.status !== 'D').map((m) => m.novo), ...(linhas?.naoRastreados ?? [])];
  const arquivosDaAlteracao = [...new Set(dosArquivos)].filter((rel) => !ehArquivoDoContraprova(rel)).sort();
  const linhasAlteradas = {};
  for (const rel of arquivosDaAlteracao) if (linhas?.mapa[rel]) linhasAlteradas[rel] = linhas.mapa[rel];
  const arquivosAdicionados = [...new Set([...mudancas.filter((m) => m.status === 'A').map((m) => m.novo), ...(linhas?.naoRastreados ?? [])])].filter((rel) => !ehArquivoDoContraprova(rel)).sort();
  return {
    ok: true,
    base,
    natureza: 'suspeitas por heurística textual sobre git diff, não condenações',
    arquivosAlterados: mudancas.length,
    arquivosNaoRastreados: linhas?.naoRastreados.length ?? 0,
    // Caminhos (relativos ao projeto) que existem na árvore de trabalho e mudaram em relação à base, incluindo os novos ainda
    // não rastreados; a prova usa para escolher onde introduzir defeitos. Os arquivos que o próprio Contraprova grava não entram.
    arquivosDaAlteracao,
    // Os que não existiam na base (adicionados ou novos ainda não rastreados): é o que permite conferir "criei este arquivo".
    arquivosAdicionados,
    // Linhas adicionadas ou modificadas de cada um: { caminho: [[ini, fim], ...] } ou "todas" (arquivo novo não rastreado).
    // Arquivo sem entrada: o git não informou linha nenhuma dele. null: não foi possível ler as linhas.
    linhasAlteradas: linhas ? linhasAlteradas : null,
    suspeitas,
    limites: [
      'Arquivos novos não rastreados entram na alteração (todas as linhas), mas não passam pela análise de enfraquecimento de testes, que compara versões.',
      'Uma alteração legítima de teste pode gerar suspeita; quem decide é uma pessoa.',
      'Uma alteração de workflow só pesa na decisão quando mexe no gatilho, no comando de teste, em condição ou em tolerância a falha, ou quando não pôde ser lida; as demais ficam listadas como informativas.',
    ],
  };
}
