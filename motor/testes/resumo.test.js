// Resumo em linguagem simples no topo do relatório e da saída de texto: seis listas fixas, sem jargão, cada item apontando
// para uma seção técnica que existe de verdade no relatório.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ancoraDoTitulo, montarResumoSimples, resumoEmMarkdown, resumoEmTexto, TITULOS_DAS_LISTAS, TITULO_DO_RESUMO } from '../src/resumo.js';
import { copiarExemplo, cli, cliJson, pastaTemporaria } from './ajuda.js';

const JARGAO = /mutante|mutação|sobreviv|heurística|adaptador|sentinela|baseline|workflow|ruleset|asserção sobrevivente|defeito sobrevivente/i;
const ROTULOS = TITULOS_DAS_LISTAS.map(([, t]) => t);

/** Texto do bloco de resumo de um relatorio.md: do título do resumo até o próximo "## ". */
function blocoDoResumo(md) {
  const ini = md.indexOf(`## ${TITULO_DO_RESUMO}`);
  assert.ok(ini > 0, 'o resumo precisa estar no relatório');
  const fim = md.indexOf('\n## ', ini + 5);
  return md.slice(ini, fim);
}

const titulosDeSecao = (md) => [...md.matchAll(/^#{2,3} (.+)$/gm)].map((m) => m[1]);

function verificarFormato(md) {
  const bloco = blocoDoResumo(md);
  // A ordem das seis listas é fixa, e todas aparecem, mesmo vazias.
  const posicoes = ROTULOS.map((r) => bloco.indexOf(`**${r}**`));
  assert.ok(posicoes.every((p) => p > 0), `faltou uma lista: ${posicoes}`);
  assert.deepEqual([...posicoes].sort((a, b) => a - b), posicoes, 'as listas estão fora de ordem');
  // O resumo é o primeiro bloco depois do título.
  assert.ok(md.indexOf(`## ${TITULO_DO_RESUMO}`) < md.indexOf('## Decisão'), 'o resumo vem antes da decisão técnica');
  assert.equal(JARGAO.test(bloco), false, `jargão no resumo: ${bloco.match(JARGAO)?.[0]}`);
  assert.ok(!bloco.includes(String.fromCharCode(0x2014)), 'travessão no resumo');
  // Cada link aponta para uma seção que existe no relatório técnico.
  const ancoras = new Set(titulosDeSecao(md).map(ancoraDoTitulo));
  const links = [...bloco.matchAll(/\]\(#([^)]+)\)/g)].map((m) => m[1]);
  assert.ok(links.length > 0, 'o resumo precisa apontar para as seções técnicas');
  for (const l of links) assert.ok(ancoras.has(l), `a âncora #${l} não existe no relatório`);
  return bloco;
}

function rodar(exemplo, ...extras) {
  const r = cliJson(['verificar', typeof exemplo === 'string' ? copiarExemplo(exemplo) : exemplo, ...extras]);
  return { ...r, md: fs.readFileSync(path.join(r.saida, 'relatorio.md'), 'utf8') };
}

test('teste fraco: o resumo diz, em português simples, que um erro colocado de propósito não foi percebido pelos testes', () => {
  const r = rodar('teste-fraco', '--mutantes', '1');
  const bloco = verificarFormato(r.md);
  assert.match(bloco, /Um erro colocado de propósito no código não foi percebido pelos testes/);
  const naoFuncionou = bloco.slice(bloco.indexOf('**O que não funcionou**'), bloco.indexOf('**O que é só hipótese**'));
  assert.match(naoFuncionou, /não foi percebido pelos testes/);
  const funcionou = bloco.slice(bloco.indexOf('**O que funcionou**'), bloco.indexOf('**O que não funcionou**'));
  assert.match(funcionou, /Os testes do projeto passaram/);
  assert.match(bloco, /não há evidência suficiente para dizer que funciona/);
});

test('teste falhando: os testes que falham vão para "o que não funcionou"', () => {
  const r = rodar('teste-falhando', '--sem-prova');
  const bloco = verificarFormato(r.md);
  const naoFuncionou = bloco.slice(bloco.indexOf('**O que não funcionou**'), bloco.indexOf('**O que é só hipótese**'));
  assert.match(naoFuncionou, /Os testes do projeto falharam/);
  assert.match(bloco, /achei um problema comprovado/);
});

test('projeto aprovado: o resumo diz que funcionou e não promete garantia', () => {
  const r = rodar('correto', '--mutantes', '6');
  const bloco = verificarFormato(r.md);
  assert.match(bloco, /não achei nada contrário/);
  assert.match(bloco, /Isso não prova que o código está sem erros/);
  assert.match(bloco, /erros colocados de propósito foram percebidos pelos testes/);
});

test('sem testes e sem prova: o que não pôde rodar aparece na lista certa', () => {
  const r = rodar('sem-testes');
  const bloco = verificarFormato(r.md);
  const naoRodou = bloco.slice(bloco.indexOf('**O que não pôde rodar**'));
  assert.match(naoRodou, /Não achei como rodar os testes/);
  const r2 = rodar('correto', '--sem-prova');
  assert.match(blocoDoResumo(r2.md), /checagem com erros colocados de propósito foi desligada/);
});

test('a saída de texto do terminal também começa pelo resumo, com as seis listas, e cita a seção técnica de cada item', () => {
  const r = cli(['verificar', copiarExemplo('teste-fraco'), '--mutantes', '1', '--saida', pastaTemporaria('cp-saida-')]);
  const linhas = r.stdout.split('\n');
  assert.match(linhas[0], /^Contraprova /);
  assert.equal(linhas[1], `${TITULO_DO_RESUMO}:`);
  const idx = ROTULOS.map((rot) => linhas.findIndex((l) => l.trim() === `${rot}:`));
  assert.ok(idx.every((i) => i > 1), idx.join(','));
  assert.deepEqual([...idx].sort((a, b) => a - b), idx);
  assert.ok(idx.at(-1) < linhas.findIndex((l) => l.startsWith('Decisão:')), 'o resumo vem antes da decisão técnica');
  assert.match(r.stdout, /\(seção "Prova de eficácia dos testes" do relatório\)/);
  assert.equal(JARGAO.test(linhas.slice(1, idx.at(-1) + 5).join('\n')), false);
});

test('com os comandos que não decidem, o resumo diz que nada foi executado', () => {
  const r = rodar('correto');
  assert.ok(blocoDoResumo(r.md));
  const e = cliJson(['esteira', copiarExemplo('esteira-permissiva')]);
  const md = fs.readFileSync(path.join(e.saida, 'relatorio.md'), 'utf8');
  const bloco = blocoDoResumo(md);
  assert.match(bloco, /este comando não dá veredito/);
  assert.match(bloco, /Nada foi executado: este comando só lê o projeto/);
  assert.match(bloco, /A esteira de publicação deixa falhas passarem/);
});

test('montarResumoSimples: cada lista só diz o que o relatório JSON mostra, e uma lista sem nada diz "Nada"', () => {
  const minimo = {
    comando: 'investigar',
    decisao: null,
    execucoes: [],
    investigacao: { totais: { arquivosDeTeste: 2, testesEstimados: 5 }, sinais: { total: 0 } },
    naoVerificado: [],
  };
  const r = montarResumoSimples(minimo);
  assert.equal(r.listas.executado.length, 0);
  assert.equal(r.listas.funcionou.length, 0);
  assert.equal(r.listas.hipotese.length, 0);
  assert.equal(r.listas.investigado.length, 1);
  const md = resumoEmMarkdown(r).join('\n');
  assert.match(md, /\*\*O que foi executado\*\*\n\n- Nada\./);
  assert.ok(resumoEmTexto(r).some((l) => l.includes('- Nada.')));
  // Nada foi inventado: sem prova, sem testes e sem esteira no JSON, nenhum item sobre isso.
  assert.ok(!md.includes('erros de propósito'));
  assert.ok(!md.includes('esteira'));
});

test('montarResumoSimples: mais de seis itens numa lista viram "E mais N", sem cortar em silêncio', () => {
  const lacunas = Array.from({ length: 3 }, (_, i) => ({ resultado: 'não detectado', arquivo: `a${i}.js`, linha: i + 1 }));
  const j = {
    comando: 'verificar',
    decisao: 'inconclusivo',
    execucoes: Array.from({ length: 8 }, (_, i) => ({ tipo: 'testes', comando: `t${i}`, unidade: `u${i}`, ecossistema: 'node', codigoDeSaida: 0 })),
    investigacao: null,
    prova: { executada: true, mutantes: lacunas, resumo: { total: 3, validos: 3, detectados: 0, naoDetectados: 3, tempoEsgotado: 0 } },
    naoVerificado: ['x'],
    comparacao: null,
    comandoDeTeste: { comando: 't0' },
  };
  const r = montarResumoSimples(j);
  assert.equal(r.listas.executado.length, 9);
  const md = resumoEmMarkdown(r).join('\n');
  assert.match(md, /E mais 3: veja as seções técnicas/);
  assert.match(md, /3 erros colocados de propósito no código não foram percebidos pelos testes/);
});
