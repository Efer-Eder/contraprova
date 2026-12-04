// Verificações independentes: o que se confere sem confiar no código nem nos testes que o agente escreveu.
// Imports e dependências pela toolchain, documentação contra implementação, critérios de aceitação executáveis,
// cruzamento entre sinais de implementação simulada, prova e testes, e (opcional) um gerador de testes por IA.
// Tudo que executa algo passa pelo mesmo executor do motor (ambiente filtrado, tempo limite e, se pedido, contêiner),
// que chega aqui como a função "rodar".
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DIRS_FORA_DO_INVENTARIO, lerTexto, listarArquivos } from './util.js';
import { ADAPTADORES, adaptadorPorId } from './ecossistemas/index.js';
import { trechoDeFalhaDeAmbiente } from './classificar.js';
import { coletarSinais } from './sinais.js';
import {
  COMANDO_DE_CONSULTA_PYTHON,
  achadoDoGo,
  analisarNode,
  analisarPython,
  consultarRegistroDoNpm,
  lerConsultaPython,
  lerDeclaradosPython,
  modulosGo,
} from './dependencias.js';
import { extrairImportsPython, resolverImportPython } from './imports.js';
import { mascarar } from './ecossistemas/index.js';
import pythonAdaptador from './ecossistemas/python.js';
import {
  LIMITE_DE_CARREGAMENTOS,
  achadosDoCarregamento,
  achadosDoCarregamentoPython,
  analisarNomesImportados,
  comandoDeCarregamentoNode,
  comandoDeCarregamentoPython,
  lerCarregamentoNode,
  lerCarregamentoPython,
  pendentesDePython,
} from './exportados.js';
import { ARQUIVO_PADRAO_DE_ALEGACAO, achadosDasAlegacoes, conferirAlegacoes, resumirAlegacoes } from './alegacoes.js';
import { analisarDocumentacao } from './documentacao.js';
import { analisarPlaceholders } from './placeholders.js';
import { NATUREZA_DOS_MOCKS, analisarMocks } from './mocks.js';
import { AVISO_DOS_CRITERIOS, executarCriterios } from './criterios.js';
import {
  AVISO_DO_GERADOR,
  DIRETORIO_DOS_GERADOS,
  coletarAssinaturas,
  coletarContratos,
  coletarDocumentacao,
  comandoIndicadoPeloGerador,
  comandoPadraoDosGerados,
  lerGerados,
  montarEntradaDoGerador,
} from './gerador.js';

export const NATUREZA_DAS_INDEPENDENTES =
  'verificações feitas pelo motor sem confiar no código nem nos testes que o agente escreveu: o que está no disco, o que a toolchain responde e o que a especificação executável exige. Suspeita não é condenação.';

const MANIFESTOS = /(?:^|\/)(?:package\.json|requirements[^/]*\.txt|pyproject\.toml|setup\.cfg|setup\.py|Pipfile|go\.mod|go\.sum)$/;
const REMOVER = { recursive: true, force: true, maxRetries: 5, retryDelay: 200 };

const ehFalha = (r) => !r || r.tempoEsgotado || r.naoExecutavel || r.erroDeExecucao || r.codigo === null || r.codigo === undefined;
const trecho = (t, n = 400) => {
  const s = (t ?? '').trim();
  return s.length > n ? `...${s.slice(-n)}` : s;
};

const motivoDoBloqueio = (b) => `o isolamento pedido não estava disponível: ${String(b).replace(/\.+$/, '')}`;

/** Carrega um pacote (import ou require) pelo executor único. Nunca lança: erro interno vira bloqueio. */
async function carregarPacote(o, comando, { adaptador, cwd, rotulo, pacote }) {
  try {
    return await o.rodar(comando, { tipo: 'carregar-dependencia', adaptador, ...(cwd ? { cwd } : {}), rotulo, extra: { pacote } });
  } catch (e) {
    return { r: null, bloqueio: `erro interno: ${e?.message ?? e}`, registro: null };
  }
}

/** Gerador de testes (opcional): roda o comando, recebe os testes e os executa numa cópia. Nunca lança. */
async function executarGeradorDeTestes(o) {
  const { comando, criterios, dir, arquivos, ecossistemaPrincipal, rodarGerador, rodarNaCopia, criarCopia, progresso } = o;
  const resultado = { comando, hipotese: true, aviso: AVISO_DO_GERADOR, situacao: 'nao-rodou', motivo: '', arquivos: [], rejeitados: [], comandoDosTestes: null, execucaoDoGerador: null, execucaoDosTestes: null, trechoDaSaida: '' };
  const trabalho = fs.mkdtempSync(path.join(os.tmpdir(), 'contraprova-gerador-'));
  let copia = null;
  try {
    const { documentos, cortados } = coletarDocumentacao(dir);
    const { assinaturas, omitidos } = coletarAssinaturas(dir, arquivos);
    const { contratos, omitidos: contratosOmitidos, total: totalDeContratos } = coletarContratos(dir, arquivos);
    const entrada = montarEntradaDoGerador({ criterios, documentacao: documentos, assinaturas, contratos });
    resultado.entrada = { criterios: criterios.length, documentos: documentos.map((d) => d.arquivo), documentosCortados: cortados, arquivosComAssinaturas: assinaturas.length, arquivosSemAssinaturaPorLimite: omitidos, contratos: totalDeContratos, arquivosComContratos: contratos.length, arquivosSemContratoPorLimite: contratosOmitidos, bytes: Buffer.byteLength(entrada) };
    progresso?.(`Gerador de testes: ${comando}`);
    const g = await rodarGerador(comando, { cwd: trabalho, entrada });
    resultado.execucaoDoGerador = g.registro?.id ?? null;
    if (g.bloqueio) {
      resultado.motivo = `o isolamento pedido não estava disponível: ${String(g.bloqueio).replace(/\.+$/, '')}`;
      return resultado;
    }
    resultado.trechoDaSaida = trecho(g.r?.saida);
    if (ehFalha(g.r) || g.r.codigo !== 0) {
      resultado.motivo = g.r?.tempoEsgotado ? 'o tempo limite estourou' : g.r?.naoExecutavel ? 'o comando do gerador não existe ou não pôde ser iniciado' : g.r?.erroDeExecucao ? `erro ao executar: ${String(g.r.erroDeExecucao).replace(/\.+$/, '')}` : `o gerador terminou com código ${g.r?.codigo}`;
      return resultado;
    }
    const gerados = lerGerados(trabalho);
    resultado.rejeitados = gerados.rejeitados;
    resultado.arquivos = gerados.arquivos.map((a) => a.rel);
    if (gerados.arquivos.length === 0) {
      resultado.situacao = 'sem-testes';
      resultado.motivo = `o gerador terminou com código 0, mas não deixou nenhum arquivo em ${DIRETORIO_DOS_GERADOS}/ (nem aceitável: ${gerados.rejeitados.length} rejeitado(s))`;
      return resultado;
    }
    const comandoDosTestes = comandoIndicadoPeloGerador(g.r.saida) ?? comandoPadraoDosGerados(ecossistemaPrincipal);
    if (!comandoDosTestes) {
      resultado.situacao = 'nao-rodou';
      resultado.motivo = `o motor não tem comando padrão para rodar testes de ${ecossistemaPrincipal ?? 'este ecossistema'}, e o gerador não indicou um (a última linha do stdout pode ser {"comando": "..."})`;
      return resultado;
    }
    resultado.comandoDosTestes = comandoDosTestes;
    copia = criarCopia();
    const base = path.join(copia.raiz, DIRETORIO_DOS_GERADOS);
    for (const a of gerados.arquivos) {
      const destino = path.join(base, ...a.rel.split('/'));
      fs.mkdirSync(path.dirname(destino), { recursive: true });
      fs.writeFileSync(destino, a.conteudo);
    }
    progresso?.(`Testes gerados: ${comandoDosTestes}`);
    const t = await rodarNaCopia(comandoDosTestes, { cwd: copia.raiz, raiz: copia.raiz });
    resultado.execucaoDosTestes = t.registro?.id ?? null;
    if (t.bloqueio) {
      resultado.motivo = `o isolamento pedido não estava disponível: ${String(t.bloqueio).replace(/\.+$/, '')}`;
      return resultado;
    }
    resultado.trechoDaSaida = trecho(t.r?.saida);
    resultado.codigoDeSaida = t.r?.codigo ?? null;
    if (ehFalha(t.r)) {
      resultado.motivo = t.r?.tempoEsgotado ? 'o tempo limite dos testes gerados estourou' : t.r?.naoExecutavel ? 'o comando dos testes gerados não existe' : `os testes gerados não puderam ser executados: ${t.r?.erroDeExecucao ?? 'sem código de saída'}`;
      return resultado;
    }
    const ausente = ADAPTADORES.map((a) => a.ferramentaAusente?.(t.r.saida, comandoDosTestes) ?? null).find(Boolean);
    const ambiente = t.r.codigo !== 0 ? trechoDeFalhaDeAmbiente(t.r.saida, ADAPTADORES) : null;
    if (t.r.codigo !== 0 && (ausente || ambiente)) {
      resultado.motivo = ausente ? `o ${ausente} não está instalado` : `falha de ambiente, não de comportamento: "${ambiente}"`;
      return resultado;
    }
    const contados = ADAPTADORES.map((a) => a.contarTestesExecutados(t.r.saida)).find((n) => n !== null) ?? null;
    resultado.testesExecutados = contados;
    if (t.r.codigo === 0 && contados === 0) {
      resultado.motivo = 'o comando terminou com sucesso, mas informou que executou zero testes';
      return resultado;
    }
    resultado.situacao = t.r.codigo === 0 ? 'passou' : 'falhou';
    resultado.motivo = t.r.codigo === 0 ? 'os testes gerados passaram (hipótese: não prova nada sozinha)' : `os testes gerados falharam (código ${t.r.codigo}): hipótese a investigar, não condenação`;
    return resultado;
  } catch (e) {
    resultado.situacao = 'nao-rodou';
    resultado.motivo = `erro interno ao rodar o gerador: ${e?.message ?? e}`;
    return resultado;
  } finally {
    fs.rmSync(trabalho, REMOVER);
    copia?.remover();
  }
}

/**
 * Roda as verificações independentes do "verificar". Nunca devolve aprovação: devolve achados, resultados de critérios e do gerador,
 * e a decisão (decidir.js) trata cada um.
 * @param {object} o
 * @param {string} o.dir
 * @param {object} o.investigacao
 * @param {object|null} o.comparacao Comparação com a base (ok) ou null.
 * @param {string|null} o.base
 * @param {object[]} o.mutantes Defeitos da prova com "arquivo" relativo à raiz do projeto.
 * @param {object[]} o.criterios
 * @param {string|null} o.gerador
 * @param {boolean} o.consultarRegistro
 * @param {Function} o.rodar (comando, { tipo, adaptador, cwd, rotulo, extra }) => { r, bloqueio, registro }
 * @param {Function} o.rodarGerador (comando, { cwd, entrada }) => { r, bloqueio, registro }
 * @param {Function} o.rodarNaCopia (comando, { cwd, raiz }) => { r, bloqueio, registro }
 * @param {Function} o.rodarNoHost (comando, { tipo, extra }) => resultado bruto com "registro"
 * @param {Function} o.criarCopia () => { raiz, remover }
 * @param {boolean} o.noConteiner
 */
export async function executarVerificacoesIndependentes(o) {
  const { dir, investigacao: inv, comparacao, base, criterios = [], gerador = null, consultarRegistro = false, carregarDependencias = false, progresso } = o;
  const arquivos = listarArquivos(dir, DIRS_FORA_DO_INVENTARIO);
  const alterados = comparacao?.ok && base ? new Set(comparacao.arquivosDaAlteracao) : null;
  const manifestoMudou = alterados ? [...alterados].some((a) => MANIFESTOS.test(a)) : false;
  const focoDosCodigos = alterados;
  const focoDasDependencias = manifestoMudou ? null : alterados;
  const achados = [];
  const limites = [];
  const dependencias = { node: null, python: null, go: [], registro: null };
  const comOrigem = (lista, origem) => lista.map((a) => ({ origem, ...a }));

  // 1. Dependências e imports
  const node = analisarNode({ dir, arquivos, foco: focoDasDependencias });
  dependencias.node = { arquivosLidos: node.arquivosLidos, limites: node.limites };
  achados.push(...comOrigem(node.achados, 'dependencias'));
  limites.push(...node.limites);

  // 1b. Nomes importados que não existem no pacote instalado (R7), sem executar o pacote
  dependencias.nomesImportados = { carregarDependencias, node: null, python: null };
  try {
    const nomes = analisarNomesImportados({ dir, arquivos, foco: focoDasDependencias, pacotesImportados: node.pacotesImportados });
    achados.push(...comOrigem(nomes.achados, 'dependencias'));
    limites.push(...nomes.limites);
    dependencias.nomesImportados.node = { ...nomes.resumo, aguardandoCarregamento: nomes.pendentes.length, carregados: 0, naoCarregados: 0 };
    if (carregarDependencias && nomes.pendentes.length > 0) {
      const lote = nomes.pendentes.slice(0, LIMITE_DE_CARREGAMENTOS);
      for (const pend of lote) {
        const comando = comandoDeCarregamentoNode(pend.spec);
        if (!comando) continue;
        progresso?.(`Carregando o pacote para conferir os nomes (executa código da dependência): ${pend.spec}`);
        const c = await carregarPacote(o, comando, { adaptador: adaptadorPorId('node'), cwd: pend.cwd, rotulo: `carregar ${pend.spec}`, pacote: pend.spec });
        const carregamento = c.bloqueio ? { ok: false, motivo: motivoDoBloqueio(c.bloqueio) } : lerCarregamentoNode(c.r);
        dependencias.nomesImportados.node[carregamento.ok ? 'carregados' : 'naoCarregados'] += 1;
        achados.push(...comOrigem(achadosDoCarregamento(pend, carregamento, c.registro?.id ?? null), 'dependencias'));
      }
      if (nomes.pendentes.length > lote.length) limites.push(`Só ${lote.length} de ${nomes.pendentes.length} pacotes foram carregados para conferir os nomes (limite por verificação).`);
    }
    if (carregarDependencias) limites.push('--carregar-dependencias: cada pacote foi carregado de verdade (import e require, ou import do módulo Python) num processo filho, o que executa código da dependência; com --isolamento conteiner isso acontece dentro do contêiner, sobre uma cópia.');
  } catch (e) {
    achados.push({ origem: 'dependencias', tipo: 'nomes-importados-nao-verificados', nivel: 'observacao', arquivo: 'package.json', linha: null, descricao: `A conferência dos nomes importados falhou por erro interno e foi ignorada: ${e?.message ?? e}`, evidencia: [] });
  }

  const temPython = arquivos.some((a) => a.endsWith('.py') && (focoDasDependencias === null || focoDasDependencias.has(a)));
  if (temPython) {
    progresso?.('Consultando o Python do projeto (biblioteca padrão e distribuições instaladas)');
    let consulta;
    try {
      const c = await o.rodar(COMANDO_DE_CONSULTA_PYTHON, { tipo: 'consulta-python', adaptador: adaptadorPorId('python'), rotulo: 'consulta ao Python' });
      consulta = c.bloqueio ? { stdlib: null, distribuicoes: null, erro: `o isolamento pedido não estava disponível: ${String(c.bloqueio).replace(/\.+$/, '')}` } : lerConsultaPython(c.r);
    } catch (e) {
      consulta = { stdlib: null, distribuicoes: null, erro: `erro interno na consulta: ${e?.message ?? e}` };
    }
    const py = analisarPython({ dir, arquivos, foco: focoDasDependencias, consulta });
    dependencias.python = { arquivosLidos: py.arquivosLidos, versao: consulta.versao ?? null, consultado: Boolean(consulta.stdlib), limites: py.limites };
    achados.push(...comOrigem(py.achados, 'dependencias'));
    limites.push(...py.limites);
    if (carregarDependencias && consulta.stdlib) {
      try {
        const importsPy = [];
        for (const rel of arquivos.filter((a) => a.endsWith('.py') && (focoDasDependencias === null || focoDasDependencias.has(a)))) {
          const texto = lerTexto(path.join(dir, ...rel.split('/')))?.replace(/\r\n/g, '\n');
          if (texto === null || texto === undefined || texto.length > 2 * 1024 * 1024) continue;
          for (const imp of extrairImportsPython(mascarar(texto, pythonAdaptador.lexico))) importsPy.push({ rel, imp });
        }
        const pendentesPy = pendentesDePython({ imports: importsPy, declarados: lerDeclaradosPython(dir, arquivos).nomes, consulta, resolverLocal: (rel, imp) => resolverImportPython(dir, rel, imp) });
        dependencias.nomesImportados.python = { aguardandoCarregamento: pendentesPy.length, carregados: 0, naoCarregados: 0 };
        for (const pend of pendentesPy.slice(0, LIMITE_DE_CARREGAMENTOS)) {
          const comando = comandoDeCarregamentoPython(pend.modulo, [...pend.nomes].sort());
          if (!comando) continue;
          progresso?.(`Importando o módulo Python para conferir os nomes (executa código da dependência): ${pend.modulo}`);
          const c = await carregarPacote(o, comando, { adaptador: adaptadorPorId('python'), rotulo: `importar ${pend.modulo}`, pacote: pend.modulo });
          const carregamento = c.bloqueio ? { ok: false, motivo: motivoDoBloqueio(c.bloqueio) } : lerCarregamentoPython(c.r);
          dependencias.nomesImportados.python[carregamento.ok ? 'carregados' : 'naoCarregados'] += 1;
          achados.push(...comOrigem(achadosDoCarregamentoPython(pend, carregamento, c.registro?.id ?? null), 'dependencias'));
        }
        if (pendentesPy.length > LIMITE_DE_CARREGAMENTOS) limites.push(`Só ${LIMITE_DE_CARREGAMENTOS} de ${pendentesPy.length} módulos Python foram importados para conferir os nomes (limite por verificação).`);
      } catch (e) {
        achados.push({ origem: 'dependencias', tipo: 'pacote-nao-carregado', nivel: 'observacao', arquivo: 'pyproject.toml', linha: null, descricao: `A conferência dos nomes importados em Python falhou por erro interno e foi ignorada: ${e?.message ?? e}`, evidencia: [] });
      }
    }
  }

  const modulos = modulosGo(arquivos).filter((m) => arquivos.some((a) => a.endsWith('.go') && (m === '' || a.startsWith(`${m}/`)) && (focoDosCodigos === null || focoDosCodigos.has(a))));
  const devnull = o.noConteiner ? '/dev/null' : process.platform === 'win32' ? 'NUL' : '/dev/null';
  for (const modulo of modulos) {
    for (const [ferramenta, comando] of [['build', `go build -o ${devnull} ./...`], ['vet', 'go vet ./...']]) {
      progresso?.(`go ${ferramenta} ./... (${modulo === '' ? 'raiz' : modulo})`);
      let r = null;
      let bloqueio = null;
      let registro = null;
      try {
        const c = await o.rodar(comando, { tipo: `go-${ferramenta}`, adaptador: adaptadorPorId('go'), cwd: modulo === '' ? dir : path.join(dir, ...modulo.split('/')), rotulo: `go ${ferramenta}`, extra: { unidade: modulo === '' ? '.' : modulo } });
        ({ r, bloqueio, registro } = c);
      } catch (e) {
        bloqueio = `erro interno: ${e?.message ?? e}`;
      }
      const a = achadoDoGo({ ferramenta, modulo, resultado: r, bloqueio });
      dependencias.go.push({ modulo: modulo === '' ? '.' : modulo, ferramenta, comando, codigoDeSaida: r?.codigo ?? null, execucao: registro?.id ?? null, situacao: a ? a.tipo : 'ok' });
      if (a) achados.push({ origem: 'dependencias', ...a, ...(registro ? { execucao: registro.id } : {}) });
    }
  }

  if (consultarRegistro) {
    if (node.pacotesImportados.size === 0) {
      dependencias.registro = { consultado: true, respostas: [], omitidos: 0, observacao: 'Nenhum pacote de terceiros importado: nada a consultar.' };
    } else {
      progresso?.(`Consultando o registro do npm (${node.pacotesImportados.size} pacote(s))`);
      const { respostas, omitidos } = await consultarRegistroDoNpm(node.pacotesImportados, (comando) => o.rodarNoHost(comando, { tipo: 'registro-npm' }));
      dependencias.registro = { consultado: true, respostas, omitidos };
      for (const r of respostas) {
        const info = node.pacotesImportados.get(r.pacote);
        const uso = info.arquivos[0];
        if (r.existe === false) {
          achados.push({
            origem: 'dependencias',
            tipo: 'pacote-inexistente-no-registro',
            nivel: 'suspeita',
            arquivo: uso.rel,
            linha: uso.linha,
            pacote: r.pacote,
            descricao: `O registro do npm respondeu que o pacote "${r.pacote}" não existe (404). Ele é importado no projeto${info.declarado ? ' e declarado no package.json' : ''}: pode ser um pacote inventado.`,
            evidencia: [`npm view ${r.pacote} name: código ${r.codigoDeSaida}`, `resposta: ${r.resposta.split(/\r?\n/).slice(0, 3).join(' | ')}`, `${uso.rel}:${uso.linha}`],
          });
        } else if (r.existe === null) {
          achados.push({
            origem: 'dependencias',
            tipo: 'registro-sem-resposta',
            nivel: 'observacao',
            arquivo: uso.rel,
            linha: uso.linha,
            pacote: r.pacote,
            descricao: `A consulta ao registro do npm sobre "${r.pacote}" não deu uma resposta que prove que existe nem que não existe (sem rede, sem o npm, tempo esgotado ou outro erro).`,
            evidencia: [`npm view ${r.pacote} name: código ${r.codigoDeSaida}`, `resposta: ${r.resposta.split(/\r?\n/).slice(0, 3).join(' | ')}`],
          });
        }
      }
      if (omitidos > 0) limites.push(`Só os primeiros ${respostas.length} pacotes foram consultados no registro; ${omitidos} ficaram de fora.`);
    }
    limites.push('A consulta ao registro do npm usa a rede e roda na máquina, fora do contêiner mesmo com --isolamento conteiner (não executa código do projeto; só lê o .npmrc dele). O ambiente filtrado vale: sem --herdar-ambiente, proxies e tokens não são repassados.');
  } else {
    limites.push('O registro do npm não foi consultado (o motor não usa a rede por padrão): um pacote inventado só é apontado como suspeita por não estar declarado. Use --consultar-registro para perguntar ao registro.');
  }

  // 2. Documentação contra implementação
  const doc = analisarDocumentacao({ dir });
  achados.push(...comOrigem(doc.achados, 'documentacao'));
  limites.push(...doc.limites);

  // 3. Sinais de implementação simulada cruzados com a prova e com os testes
  let sinais = [];
  try {
    sinais = coletarSinais(dir, arquivos).todos;
  } catch {
    sinais = [];
  }
  const ph = analisarPlaceholders({ dir, arquivos, sinais, mutantes: o.mutantes ?? [], foco: focoDosCodigos });
  achados.push(...comOrigem(ph.achados, 'placeholders'));
  limites.push(...ph.limites);

  // 3b. Auditoria de mocks nos testes (R12)
  const mk = analisarMocks({ dir, arquivos, mutantes: o.mutantes ?? [], foco: focoDosCodigos });
  achados.push(...comOrigem(mk.achados, 'mocks'));
  limites.push(...mk.limites);

  // 3c. Alegações do agente (R5, R21) conferidas contra a evidência do próprio motor
  let alegacoes = null;
  if (o.alegacoes) {
    const al = o.alegacoes;
    let resultados = [];
    if (al.ok) {
      let copia = null;
      try {
        resultados = await conferirAlegacoes({
          dir,
          alegacoes: al.alegacoes,
          testes: o.testes ?? { situacao: 'nao-verificavel', detalhe: 'o resultado dos testes não foi informado' },
          comparacao,
          base,
          inventario: inv?.inventario ?? [],
          sinais,
          placeholders: ph.achados,
          progresso,
          executarComando: async (comando) => {
            copia ??= o.criarCopia();
            return o.rodarNaCopia(comando, { cwd: copia.raiz, raiz: copia.raiz, tipo: 'alegacao', rotulo: 'comando alegado' });
          },
        });
      } catch (e) {
        resultados = [];
        al.erro = `erro interno ao conferir as alegações: ${e?.message ?? e}`;
        al.ok = false;
      } finally {
        copia?.remover();
      }
    }
    alegacoes = resumirAlegacoes({ origem: al.origem, arquivo: al.arquivo, resultados, erro: al.ok ? null : al.erro, ignoradas: al.ignoradas });
    achados.push(...achadosDasAlegacoes(resultados, al.arquivo ?? ARQUIVO_PADRAO_DE_ALEGACAO));
    limites.push('Alegações: só o JSON documentado é lido (texto livre não é interpretado); o arquivo é editável pelo agente. Comandos alegados rodam numa cópia do projeto, pelo mesmo executor (ambiente filtrado e, se pedido, contêiner).');
  }

  // 4. Critérios de aceitação executáveis
  const resultadosDosCriterios = criterios.length > 0
    ? await executarCriterios(criterios, (comando, c) => o.rodar(comando, { tipo: 'criterio', adaptador: adaptadorPorId(inv?.ecossistemas?.[0]) ?? null, rotulo: `critério ${c.id}`, extra: { criterio: c.id } }), progresso)
    : [];

  // 5. Gerador opcional
  let geracao = null;
  if (gerador) {
    geracao = await executarGeradorDeTestes({
      comando: gerador,
      criterios,
      dir,
      arquivos,
      ecossistemaPrincipal: inv?.ecossistemaDoComando ?? inv?.ecossistemas?.[0] ?? null,
      rodarGerador: o.rodarGerador,
      rodarNaCopia: o.rodarNaCopia,
      criarCopia: o.criarCopia,
      progresso,
    });
  }

  const suspeitas = achados.filter((a) => a.nivel === 'suspeita');
  return {
    natureza: NATUREZA_DAS_INDEPENDENTES,
    foco: alterados ? { arquivos: [...alterados].sort(), dependenciasEmTodoOProjeto: manifestoMudou, motivo: manifestoMudou ? 'um manifesto de dependências mudou, então as dependências foram conferidas no projeto inteiro' : 'só os arquivos alterados em relação à base' } : null,
    achados,
    suspeitas: suspeitas.length,
    observacoes: achados.length - suspeitas.length,
    dependencias,
    mocks: { natureza: NATUREZA_DOS_MOCKS, ...mk.resumo },
    documentacao: { arquivosLidos: doc.arquivosLidos, omitidos: doc.omitidos },
    criterios: { total: criterios.length, aviso: criterios.length > 0 ? AVISO_DOS_CRITERIOS : null, resultados: resultadosDosCriterios },
    gerador: geracao,
    alegacoes,
    limites: [...new Set(limites)],
  };
}
