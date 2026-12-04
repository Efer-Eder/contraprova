// R14, contratos declarados que o gerador de testes recebe: tipos (TypeScript e .d.ts), JSDoc, type hints, docstrings do Python
// e assinaturas do Go, cada um com a origem (arquivo:linha) e a natureza ("contrato declarado" ou "hipótese"). A regra que
// importa: o CORPO das funções nunca entra no payload, nem de função de uma linha, nem de arrow function.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { cliJson, copiarExemplo, criarProjeto, pastaTemporaria } from './ajuda.js';
import { DIRETORIO_DOS_GERADOS, coletarContratos, montarEntradaDoGerador } from '../src/gerador.js';
import { contratosDeGo, contratosDeNode, contratosDePython } from '../src/contratos.js';

const barras = (p) => p.replace(/\\/g, '/');
const por = (itens, nome) => itens.find((i) => i.nome === nome);

const TS = `/**
 * Soma dois números.
 * @param {number} a primeiro
 * @param {number} b segundo
 * @returns {number} a soma
 */
export function somar(a, b) { return a + b + CORPO_SOMAR; }
export function tipada(a: number, b: string): Promise<{ ok: boolean }> { return CORPO_TIPADA(a); }
export async function assincrona(x: string): Promise<void> { CORPO_ASSINCRONA(); }
export const seta = (x: number): number => x * CORPO_SETA;
export const semTipo = (x) => x * CORPO_SEM_TIPO;
export const unico = x => x + CORPO_UNICO;
export const expr = function (a: string): string { return CORPO_EXPR; };
export const valor: Config = { chave: CORPO_VALOR };
export interface Opcoes { nome: string; idade?: number }
export type Par = [string, number];
export enum Cor { Vermelho = CORPO_ENUM }
export class Servico extends Base implements Contrato { metodo() { return CORPO_METODO; } }
exports.legado = function (a, b) { return CORPO_LEGADO; };
function interna(a: number): number { return CORPO_INTERNA; }
`;

test('TypeScript e JavaScript: assinatura com tipos, JSDoc e natureza; função de uma linha e arrow function nunca levam o corpo', () => {
  const itens = contratosDeNode(TS, 'src/a.ts');
  const json = JSON.stringify(itens);
  assert.equal(/CORPO_/.test(json), false, `o corpo vazou: ${json.match(/CORPO_\w+/g)}`);

  const somar = por(itens, 'somar');
  assert.equal(somar.assinatura, 'function somar(a, b)');
  assert.deepEqual(somar.documentacao, ['@param {number} a primeiro', '@param {number} b segundo', '@returns {number} a soma']);
  assert.equal(somar.natureza, 'contrato declarado', 'JSDoc com tipos é contrato');
  assert.equal(somar.origem, 'src/a.ts:7');

  assert.equal(por(itens, 'tipada').assinatura, 'function tipada(a: number, b: string): Promise<{ ok: boolean }>');
  assert.equal(por(itens, 'tipada').natureza, 'contrato declarado');
  assert.equal(por(itens, 'assincrona').assinatura, 'async function assincrona(x: string): Promise<void>');
  assert.equal(por(itens, 'seta').assinatura, 'seta = (x: number): number');
  assert.equal(por(itens, 'seta').natureza, 'contrato declarado');
  assert.equal(por(itens, 'expr').assinatura, 'expr = function (a: string): string');

  // Sem tipo nenhum, é só um nome sugestivo: hipótese.
  assert.equal(por(itens, 'semTipo').natureza, 'hipótese');
  assert.equal(por(itens, 'semTipo').assinatura, 'semTipo = (x)');
  assert.equal(por(itens, 'unico').natureza, 'hipótese');
  assert.equal(por(itens, 'legado').natureza, 'hipótese');
  assert.equal(por(itens, 'legado').assinatura, 'legado(a, b)');

  assert.equal(por(itens, 'valor').assinatura, 'valor: Config');
  assert.equal(por(itens, 'Opcoes').assinatura, 'interface Opcoes { nome: string; idade?: number }');
  assert.equal(por(itens, 'Par').assinatura, 'type Par = [string, number]');
  assert.equal(por(itens, 'Cor').assinatura, 'enum Cor', 'enum: só o nome, sem os valores');
  assert.equal(por(itens, 'Servico').assinatura, 'class Servico extends Base implements Contrato', 'classe: só o cabeçalho');
  assert.equal(itens.some((i) => i.nome === 'interna'), false, 'o que não é exportado não é contrato');
  assert.ok(itens.every((i) => /^src\/a\.ts:\d+$/.test(i.origem)));
  assert.ok(itens.every((i) => ['contrato declarado', 'hipótese'].includes(i.natureza)));
});

test('.d.ts: toda declaração é contrato declarado, sem corpo por definição', () => {
  const dts = 'export declare function a(x: number): string;\nexport declare const b: { c: number };\nexport declare class K { m(): void }\nexport interface I { a: string }\ndeclare function interna(): void;\n';
  const itens = contratosDeNode(dts, 'tipos/x.d.ts');
  assert.deepEqual(itens.map((i) => i.nome).sort(), ['I', 'K', 'a', 'b', 'interna']);
  assert.ok(itens.every((i) => i.natureza === 'contrato declarado'));
  assert.equal(por(itens, 'a').assinatura, 'function a(x: number): string');
});

test('JavaScript sem tipo: nome e parâmetros são hipótese, a menos que o JSDoc traga tipos', () => {
  const js = '/** @param {string} nome */\nexport function oi(nome) { return CORPO_OI; }\nexport function nu(a, b) { return CORPO_NU; }\nexport const f = (a) => CORPO_F;\n';
  const itens = contratosDeNode(js, 'src/a.js');
  assert.equal(/CORPO_/.test(JSON.stringify(itens)), false);
  assert.equal(por(itens, 'oi').natureza, 'contrato declarado');
  assert.equal(por(itens, 'nu').natureza, 'hipótese');
  assert.equal(por(itens, 'f').natureza, 'hipótese');
  assert.equal(por(itens, 'f').assinatura, 'f = (a)');
});

const PY = `def soma(a: int, b: int = 2) -> int:
    """Soma dois inteiros."""
    return a + b + CORPO_SOMA
def uma_linha(a): return CORPO_UMA_LINHA
async def multi(
    a: str,
    b,
) -> dict[str, int]:
    return CORPO_MULTI
def _privada(a: int) -> int:
    return CORPO_PRIVADA
class Servico(Base):
    """Serviço de exemplo."""
    def metodo(self): return CORPO_METODO
`;

test('Python: type hints e docstring são contrato, função sem nada é hipótese, o corpo (inclusive o de uma linha) fica de fora', () => {
  const itens = contratosDePython(PY, 'mod.py');
  assert.equal(/CORPO_/.test(JSON.stringify(itens)), false);
  const soma = por(itens, 'soma');
  assert.equal(soma.assinatura, 'def soma(a: int, b: int = 2) -> int');
  assert.deepEqual(soma.documentacao, ['Soma dois inteiros.']);
  assert.equal(soma.natureza, 'contrato declarado');
  assert.equal(soma.origem, 'mod.py:1');
  assert.equal(por(itens, 'uma_linha').assinatura, 'def uma_linha(a)');
  assert.equal(por(itens, 'uma_linha').natureza, 'hipótese');
  assert.equal(por(itens, 'multi').assinatura, 'async def multi(a: str, b,) -> dict[str, int]');
  assert.equal(por(itens, 'multi').natureza, 'contrato declarado');
  assert.equal(itens.some((i) => i.nome === '_privada'), false);
  assert.equal(por(itens, 'Servico').assinatura, 'class Servico(Base)');
  assert.deepEqual(por(itens, 'Servico').documentacao, ['Serviço de exemplo.']);
  assert.equal(itens.some((i) => i.nome === 'metodo'), false, 'método de classe não é item de nível superior');
});

const GO = `// Soma soma dois inteiros.
func Soma(a, b int) (int, error) { return a + CORPO_SOMA, nil }
func (s *Servico) Rodar(x string) bool { return CORPO_RODAR }
func Uma() struct{ A int } { return CORPO_UMA }
func privada() int { return CORPO_PRIVADA }
type Registro struct { A int; B string }
`;

test('Go: assinaturas de funções, métodos e tipos exportados, com o comentário de documentação e sem corpo', () => {
  const itens = contratosDeGo(GO, 'x.go');
  assert.equal(/CORPO_/.test(JSON.stringify(itens)), false);
  assert.equal(por(itens, 'Soma').assinatura, 'func Soma(a, b int) (int, error)');
  assert.deepEqual(por(itens, 'Soma').documentacao, ['Soma soma dois inteiros.']);
  assert.equal(por(itens, 'Servico.Rodar').assinatura, 'func (s *Servico) Rodar(x string) bool');
  assert.equal(por(itens, 'Servico.Rodar').tipo, 'metodo');
  assert.equal(por(itens, 'Uma').assinatura, 'func Uma() struct{ A int }');
  assert.equal(por(itens, 'Registro').assinatura, 'type Registro struct { A int; B string }');
  assert.equal(itens.some((i) => i.nome === 'privada'), false);
  assert.ok(itens.every((i) => i.natureza === 'contrato declarado'));
});

test('um erro de leitura não despeja código: assinatura sem terminador seguro perde o retorno, nunca ganha o corpo', () => {
  const sujo = 'export function f(a: number): ' + 'Promise<'.repeat(200) + ' { return CORPO_SUJO; }\n';
  const itens = contratosDeNode(sujo, 'src/a.ts');
  assert.equal(/CORPO_/.test(JSON.stringify(itens)), false);
  assert.ok(itens.every((i) => (i.assinatura ?? '').length <= 400));
  const longa = `export function g(${'a: number, '.repeat(200)}z: number): number { return CORPO_LONGA; }\n`;
  const g = contratosDeNode(longa, 'src/b.ts');
  assert.equal(/CORPO_/.test(JSON.stringify(g)), false);
  assert.ok(g[0].assinatura.length <= 400);
});

test('coletarContratos: ignora testes, agrupa por arquivo, respeita os limites e diz o que omitiu', () => {
  const dir = criarProjeto({
    'src/a.ts': TS,
    'src/b.py': PY,
    'src/c.go': GO,
    'src/a.test.ts': "export function teste(a: number): number { return 1; }\n",
    'src/vazio.js': '// nada exportado\n',
    'README.md': 'export function naoEhCodigo(a: number) {}\n',
  });
  const arquivos = ['src/a.ts', 'src/b.py', 'src/c.go', 'src/a.test.ts', 'src/vazio.js', 'README.md'];
  const r = coletarContratos(dir, arquivos);
  assert.deepEqual(r.contratos.map((c) => c.arquivo), ['src/a.ts', 'src/b.py', 'src/c.go']);
  assert.equal(r.total, r.contratos.reduce((s, c) => s + c.itens.length, 0));
  const poucos = coletarContratos(dir, arquivos, { maximoDeItens: 5 });
  assert.equal(poucos.total, 5);
  assert.equal(poucos.omitidos, 3, "os arquivos que sobraram depois do limite, tenham ou não contratos");
  assert.equal(coletarContratos(dir, arquivos, { maximoDeArquivos: 1 }).omitidos, 3);
});

test('montarEntradaDoGerador inclui os contratos e as instruções explicam a natureza de cada item', () => {
  const e = JSON.parse(montarEntradaDoGerador({ criterios: [], documentacao: [], assinaturas: [], contratos: [{ arquivo: 'a.ts', itens: [{ nome: 'f', natureza: 'hipótese', origem: 'a.ts:1' }] }] }));
  assert.equal(e.contratos[0].itens[0].origem, 'a.ts:1');
  assert.match(e.instrucoes, /contrato declarado/);
  assert.match(e.instrucoes, /hipótese/);
  assert.match(e.instrucoes, /nunca o corpo das funções/);
  assert.deepEqual(JSON.parse(montarEntradaDoGerador({ criterios: [], documentacao: [], assinaturas: [] })).contratos, []);
});

test('pela CLI: o gerador recebe os contratos (com origem e natureza) e nenhum corpo de função, e o relatório conta os contratos', { timeout: 300000 }, () => {
  const dir = copiarExemplo('verificacoes-ok');
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'tipos.ts'), TS);
  fs.writeFileSync(path.join(dir, 'src', 'modulo.py'), PY);
  fs.writeFileSync(path.join(dir, 'src', 'pacote.go'), GO);
  const pasta = pastaTemporaria('cp-gerador-');
  const script = path.join(pasta, 'gerador.mjs');
  const dump = path.join(pasta, 'dump.json');
  fs.writeFileSync(script, `import fs from 'node:fs';\nlet e = '';\nprocess.stdin.setEncoding('utf8');\nfor await (const c of process.stdin) e += c;\nfs.writeFileSync(process.argv[2], e);\nfs.mkdirSync('${DIRETORIO_DOS_GERADOS}', { recursive: true });\nfs.writeFileSync('${DIRETORIO_DOS_GERADOS}/x.test.js', "import test from 'node:test';\\ntest('x', () => {});\\n");\n`);
  const r = cliJson(['verificar', dir, '--sem-base', '--sem-prova', '--gerador', `node "${barras(script)}" "${barras(dump)}"`]);
  assert.equal(r.json.independentes.gerador.situacao, 'passou', r.stdout.slice(0, 2000) + r.stderr);
  const entrada = JSON.parse(fs.readFileSync(dump, 'utf8'));
  const texto = JSON.stringify(entrada);
  assert.equal(/CORPO_/.test(texto), false, `corpo de função no payload: ${texto.match(/CORPO_\w+/g)}`);
  const arquivos = entrada.contratos.map((c) => c.arquivo);
  assert.ok(['src/tipos.ts', 'src/modulo.py', 'src/pacote.go'].every((a) => arquivos.includes(a)), arquivos.join(','));
  const ts = entrada.contratos.find((c) => c.arquivo === 'src/tipos.ts').itens;
  assert.equal(por(ts, 'tipada').origem, 'src/tipos.ts:8');
  assert.equal(por(ts, 'tipada').natureza, 'contrato declarado');
  assert.equal(por(ts, 'semTipo').natureza, 'hipótese');
  assert.deepEqual(entrada.assinaturas.find((a) => a.arquivo === 'src/calc.js').simbolos.map((s) => s.nome).sort(), ['arredondar', 'maior', 'soma', 'versao'], 'as assinaturas que já existiam continuam iguais');
  assert.ok(r.json.independentes.gerador.entrada.contratos > 10);
  assert.ok(r.json.independentes.gerador.entrada.arquivosComContratos >= 3);
  assert.match(fs.readFileSync(path.join(r.saida, 'relatorio.md'), 'utf8'), /contrato\(s\) declarado\(s\) \(tipos, JSDoc, type hints, docstrings\)/);
});
