// Ruído conhecido dos sinais por nome: placeholder, mock e fake em código legítimo de interface ou de demonstração.
// Nome com mock, fake ou placeholder nunca sobe para suspeita no cruzamento (só sinais fortes sobem), e o atributo
// placeholder de interface nem chega a ser sinal. Os casos verdadeiros continuam detectados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PACKAGE_JSON_TESTE, criarProjeto } from './ajuda.js';
import { investigar } from '../src/investigar.js';
import { analisarPlaceholders } from '../src/placeholders.js';
import { coletarSinais } from '../src/sinais.js';
import { DIRS_FORA_DO_INVENTARIO, listarArquivos } from '../src/util.js';

const TESTE_QUE_CARREGA = (arquivo) => `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport * as m from '../src/${arquivo}';\ntest('carrega', () => assert.ok(m));\n`;

const FIXTURES = {
  'src/campo.tsx': [
    'type Props = { placeholder?: string };',
    'export const Campo = (props: Props) => <input placeholder={props.placeholder} />;',
    'export const Titulo = (t: any) => <input placeholder={t.home.placeholder} />;',
    'export const Outro = ({ valor, placeholder }: any) => <input value={valor} placeholder={placeholder} />;',
    '',
  ].join('\n'),
  'src/estilo.js': "export const css = '.pin::placeholder{color:#888}';\n",
  'src/provedores.js': [
    "import { criarProvedorMock } from './provedores/mock.js';",
    "export const opcoes = [{ valor: 'mock', rotulo: 'Demonstração' }];",
    "export const configuracao = { tipo: 'mock', urlBase: 'http://localhost' };",
    'export const provedor = criarProvedorMock();',
    '',
  ].join('\n'),
  'src/provedores/mock.js': 'export const criarProvedorMock = () => ({ nome: "mock" });\n',
  'src/fake-data.js': 'export const usuarioFake = { nome: "Maria" };\n',
};

function analisar(arquivos, mutantes = []) {
  const dir = criarProjeto({ 'package.json': PACKAGE_JSON_TESTE, ...arquivos });
  const lista = listarArquivos(dir, DIRS_FORA_DO_INVENTARIO);
  return { dir, lista, r: analisarPlaceholders({ dir, arquivos: lista, sinais: coletarSinais(dir, lista).todos, mutantes }) };
}

test('placeholder de interface, CSS e provedor de demonstração: nenhuma suspeita, mesmo sem teste e com defeito sobrevivente em cada arquivo', () => {
  const arquivos = { ...FIXTURES, 'src/a.js': 'export const a = 1;\n', 'test/a.test.js': TESTE_QUE_CARREGA('a.js') };
  const sobreviventes = Object.keys(FIXTURES).map((arquivo, i) => ({ id: i + 1, arquivo, linha: 1, troca: 'x', resultado: 'não detectado' }));
  const { r } = analisar(arquivos, sobreviventes);
  assert.deepEqual(r.achados, []);
});

test('o atributo placeholder de interface não é sinal; mock e fake continuam só como pista; a palavra solta em produção continua sendo sinal', () => {
  const { dir, lista } = analisar({ ...FIXTURES, 'src/a.js': 'export const a = 1;\n' });
  const sinais = coletarSinais(dir, lista).todos;
  const daInterface = sinais.filter((s) => /campo\.tsx|estilo\.js/.test(s.arquivo));
  assert.deepEqual(daInterface, [], 'placeholder de interface não é nem pista');
  assert.ok(sinais.some((s) => s.tipo === 'nome-suspeito' && /provedores\.js/.test(s.arquivo)), 'mock segue como pista');
  const real = investigar(criarProjeto({ 'package.json': PACKAGE_JSON_TESTE, 'src/a.js': "const PLACEHOLDER = 3;\nconst texto = 'placeholder';\n// placeholder para o valor real\n" })).sinais;
  assert.equal(real.totais['nome-suspeito'], 3);
});

test('os casos verdadeiros seguem detectados: não implementado e corpo vazio, sem teste que carregue o arquivo', () => {
  const arquivos = {
    'src/a.js': 'export const a = 1;\n',
    'test/a.test.js': TESTE_QUE_CARREGA('a.js'),
    'src/pagamento.js': "export function cobrar(valor) {\n  throw new Error('not implemented');\n}\n",
    'src/vazio.js': 'export function sincronizar() {}\n',
  };
  const { r } = analisar(arquivos);
  assert.deepEqual(r.achados.map((a) => a.arquivo).sort(), ['src/pagamento.js', 'src/vazio.js']);
  assert.ok(r.achados.every((a) => a.tipo === 'implementacao-simulada-sem-prova' && a.nivel === 'suspeita'));
});

test('sinal forte com defeito sobrevivente sobe; nome-suspeito no mesmo arquivo com defeito sobrevivente não', () => {
  const forte = { 'src/a.js': 'export const a = 1;\n', 'test/a.test.js': TESTE_QUE_CARREGA('a.js'), 'src/x.js': "export function f(v) {\n  return v * 2;\n}\nexport function g() {\n  throw new Error('not implemented');\n}\n" };
  const sobrevivente = [{ id: 1, arquivo: 'src/x.js', linha: 2, troca: '* por /', resultado: 'não detectado' }];
  assert.equal(analisar({ ...forte, 'test/x.test.js': TESTE_QUE_CARREGA('x.js') }, sobrevivente).r.achados.length, 1);
  const fraco = { ...forte, 'src/x.js': 'const TAXA_MOCK = 2;\nexport function f(v) {\n  return v * TAXA_MOCK;\n}\n', 'test/x.test.js': TESTE_QUE_CARREGA('x.js') };
  assert.deepEqual(analisar(fraco, sobrevivente).r.achados, []);
});
