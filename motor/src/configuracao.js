import fs from 'node:fs';
import path from 'node:path';
import { sha256 } from './util.js';
import { MODOS_DE_ISOLAMENTO, PADRAO_DE_ISOLAMENTO, referenciaDeImagemValida } from './isolamento.js';

export const NOME_DO_ARQUIVO = 'contraprova.json';
export const ESQUEMA_ATUAL = 1;
export const PADROES = { tempoLimiteSegundos: 600, mutantes: 10 };

export const AVISO_DE_EDICAO =
  'O contraprova.json é editável por quem edita o projeto, inclusive o agente de IA. Ele ajusta o motor, não é política protegida e não impede nada.';

const CHAVES_CONHECIDAS = ['esquema', 'comandoDeTeste', 'tempoLimiteSegundos', 'mutantes', 'ambiente', 'unidades', 'isolamento', 'imagemDeConteiner'];
const CHAVES_DA_UNIDADE = ['comandoDeTeste', 'ecossistema'];

export class ErroDeConfiguracao extends Error {}

/**
 * Valida o texto do contraprova.json. Nada é ignorado em silêncio: chave desconhecida,
 * esquema desconhecido e valor fora do tipo são erros.
 */
export function validarConfiguracao(texto) {
  let dados;
  try {
    dados = JSON.parse(texto.charCodeAt(0) === 0xfeff ? texto.slice(1) : texto);
  } catch (e) {
    return { ok: false, erro: `não é um JSON válido (${e.message})` };
  }
  if (dados === null || typeof dados !== 'object' || Array.isArray(dados)) {
    return { ok: false, erro: 'o conteúdo precisa ser um objeto JSON' };
  }
  for (const chave of Object.keys(dados)) {
    if (!CHAVES_CONHECIDAS.includes(chave)) {
      return { ok: false, erro: `chave desconhecida "${chave}" (as conhecidas são: ${CHAVES_CONHECIDAS.join(', ')})` };
    }
  }
  if (dados.esquema === undefined) return { ok: false, erro: 'falta a chave "esquema"' };
  if (dados.esquema !== ESQUEMA_ATUAL) {
    return { ok: false, erro: `esquema ${JSON.stringify(dados.esquema)} desconhecido (esta versão entende só o esquema ${ESQUEMA_ATUAL})` };
  }
  const saida = { comandoDeTeste: null };
  if (dados.comandoDeTeste !== undefined && dados.comandoDeTeste !== null) {
    if (typeof dados.comandoDeTeste !== 'string' || dados.comandoDeTeste.trim() === '') {
      return { ok: false, erro: '"comandoDeTeste" precisa ser um texto não vazio ou null' };
    }
    saida.comandoDeTeste = dados.comandoDeTeste;
  }
  if (dados.tempoLimiteSegundos !== undefined) {
    const t = dados.tempoLimiteSegundos;
    if (typeof t !== 'number' || !Number.isFinite(t) || t <= 0) return { ok: false, erro: '"tempoLimiteSegundos" precisa ser um número maior que zero' };
    saida.tempoLimiteSegundos = t;
  }
  if (dados.mutantes !== undefined) {
    const m = dados.mutantes;
    if (typeof m !== 'number' || !Number.isInteger(m) || m <= 0) return { ok: false, erro: '"mutantes" precisa ser um inteiro maior que zero' };
    saida.mutantes = m;
  }
  if (dados.ambiente !== undefined) {
    const a = dados.ambiente;
    if (!Array.isArray(a) || a.some((n) => typeof n !== 'string' || !/^[A-Za-z_][A-Za-z0-9_()]*$/.test(n))) {
      return { ok: false, erro: '"ambiente" precisa ser uma lista de nomes de variáveis (só os nomes, nunca os valores), por exemplo ["MINHA_VARIAVEL"]' };
    }
    saida.ambiente = [...new Set(a)];
  }
  if (dados.isolamento !== undefined) {
    if (!MODOS_DE_ISOLAMENTO.includes(dados.isolamento)) {
      return { ok: false, erro: `"isolamento" precisa ser um destes modos: ${MODOS_DE_ISOLAMENTO.map((m) => `"${m}"`).join(', ')}` };
    }
    saida.isolamento = dados.isolamento;
  }
  if (dados.imagemDeConteiner !== undefined) {
    if (!referenciaDeImagemValida(dados.imagemDeConteiner)) {
      return { ok: false, erro: '"imagemDeConteiner" precisa ser o nome de uma imagem já baixada, de preferência fixada por digest (por exemplo "node:22-bookworm-slim@sha256:..."), sem espaços e sem começar por "-"' };
    }
    saida.imagemDeConteiner = dados.imagemDeConteiner;
  }
  if (dados.unidades !== undefined) {
    const u = dados.unidades;
    if (u === null || typeof u !== 'object' || Array.isArray(u)) {
      return { ok: false, erro: '"unidades" precisa ser um objeto que liga o caminho de cada unidade ao seu comando, por exemplo {"packages/api": {"comandoDeTeste": "npm test"}}' };
    }
    if (saida.comandoDeTeste !== null) {
      return { ok: false, erro: '"comandoDeTeste" e "unidades" não podem ser usados juntos: o comando único roda na raiz e as unidades não seriam executadas separadamente. Use um ou o outro' };
    }
    saida.unidades = {};
    for (const [caminho, valor] of Object.entries(u)) {
      if (!caminhoDeUnidadeValido(caminho)) {
        return { ok: false, erro: `caminho de unidade inválido em "unidades": ${JSON.stringify(caminho)} (use um caminho relativo à raiz, com "/", sem "..", sem barra no fim; "." é a raiz)` };
      }
      if (valor === null || typeof valor !== 'object' || Array.isArray(valor)) {
        return { ok: false, erro: `"unidades".${JSON.stringify(caminho)} precisa ser um objeto com "comandoDeTeste"` };
      }
      for (const chave of Object.keys(valor)) {
        if (!CHAVES_DA_UNIDADE.includes(chave)) {
          return { ok: false, erro: `chave desconhecida "${chave}" em "unidades".${JSON.stringify(caminho)} (as conhecidas são: ${CHAVES_DA_UNIDADE.join(', ')})` };
        }
      }
      if (typeof valor.comandoDeTeste !== 'string' || valor.comandoDeTeste.trim() === '') {
        return { ok: false, erro: `"unidades".${JSON.stringify(caminho)}.comandoDeTeste precisa ser um texto não vazio` };
      }
      if (valor.ecossistema !== undefined && (typeof valor.ecossistema !== 'string' || !/^[a-z]+$/.test(valor.ecossistema))) {
        return { ok: false, erro: `"unidades".${JSON.stringify(caminho)}.ecossistema precisa ser o id do ecossistema, por exemplo "node", "python" ou "go"` };
      }
      saida.unidades[caminho] = { comandoDeTeste: valor.comandoDeTeste, ...(valor.ecossistema !== undefined ? { ecossistema: valor.ecossistema } : {}) };
    }
  }
  return { ok: true, dados: saida };
}

/** Caminho relativo à raiz, com "/", sem "..", sem barra no começo ou no fim. "." é a raiz. */
function caminhoDeUnidadeValido(c) {
  if (c === '.') return true;
  if (c === '' || c.includes('\\') || c.startsWith('/') || c.endsWith('/') || /^[A-Za-z]:/.test(c)) return false;
  return c.split('/').every((p) => p !== '' && p !== '.' && p !== '..');
}

/** Lê <dir>/contraprova.json. Arquivo inexistente: { existe: false }. Arquivo inválido: lança ErroDeConfiguracao. */
export function lerConfiguracao(dir) {
  const abs = path.join(dir, NOME_DO_ARQUIVO);
  let texto;
  try {
    texto = fs.readFileSync(abs, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return { existe: false };
    throw new ErroDeConfiguracao(`${NOME_DO_ARQUIVO} não pôde ser lido: ${e.message}`);
  }
  const r = validarConfiguracao(texto);
  if (!r.ok) throw new ErroDeConfiguracao(`${NOME_DO_ARQUIVO} inválido: ${r.erro}.`);
  return { existe: true, arquivo: NOME_DO_ARQUIVO, sha256: sha256(texto), dados: r.dados };
}

export function montarConfiguracao({ comandoDeTeste = null, tempoLimiteSegundos = PADROES.tempoLimiteSegundos, mutantes = PADROES.mutantes } = {}) {
  return { esquema: ESQUEMA_ATUAL, comandoDeTeste, tempoLimiteSegundos, mutantes };
}

/**
 * Compara duas versões do arquivo (null = ausente) e devolve em que ponto a nova enfraquece a
 * fiscalização. "detectado" é o comando que a investigação estática acha hoje, usado quando o
 * arquivo não fixa o comando. Tempo limite "muito menor" = menos da metade.
 */
export function enfraquecimentos(antes, depois, detectado) {
  if (antes && !depois) {
    return [`O ${NOME_DO_ARQUIVO} foi removido: voltam os valores padrão e some o que estava fixado.`];
  }
  if (!depois) return [];
  const efetivo = (d) => ({
    comando: d?.comandoDeTeste ?? detectado ?? null,
    unidades: d?.unidades ?? {},
    tempo: d?.tempoLimiteSegundos ?? PADROES.tempoLimiteSegundos,
    mutantes: d?.mutantes ?? PADROES.mutantes,
    isolamento: d?.isolamento ?? PADRAO_DE_ISOLAMENTO,
    imagem: d?.imagemDeConteiner ?? null,
  });
  const a = efetivo(antes);
  const n = efetivo(depois);
  const achados = [];
  if (n.comando !== a.comando) {
    achados.push(`O comando de teste mudou de ${a.comando ? `"${a.comando}"` : 'nenhum'} para ${n.comando ? `"${n.comando}"` : 'nenhum'}.`);
  }
  for (const caminho of [...new Set([...Object.keys(a.unidades), ...Object.keys(n.unidades)])].sort()) {
    const antigo = a.unidades[caminho]?.comandoDeTeste ?? null;
    const novo = n.unidades[caminho]?.comandoDeTeste ?? null;
    if (antigo !== novo) {
      achados.push(`O comando de teste da unidade "${caminho}" mudou de ${antigo ? `"${antigo}"` : 'o detectado'} para ${novo ? `"${novo}"` : 'o detectado'}.`);
    }
  }
  if (a.isolamento === 'conteiner' && n.isolamento !== 'conteiner') {
    achados.push(`O isolamento por contêiner foi desligado (de "${a.isolamento}" para "${n.isolamento}"): o código do projeto volta a rodar na máquina, sem isolamento.`);
  }
  if (a.isolamento === 'conteiner' && n.isolamento === 'conteiner' && n.imagem !== a.imagem) {
    achados.push(`A imagem do contêiner mudou de ${a.imagem ? `"${a.imagem}"` : 'a padrão do ecossistema'} para ${n.imagem ? `"${n.imagem}"` : 'a padrão do ecossistema'}: é outro ambiente de execução.`);
  }
  if (n.mutantes < a.mutantes) achados.push(`A quantidade de defeitos introduzidos caiu de ${a.mutantes} para ${n.mutantes}.`);
  if (n.tempo < a.tempo / 2) achados.push(`O tempo limite caiu de ${a.tempo} para ${n.tempo} segundos (menos da metade).`);
  return achados;
}
