// R12: auditoria de mocks. Suspeita só para o teste que substitui um módulo do projeto e confere a resposta desse mesmo módulo;
// mocks legítimos (rede, relógio, IA, módulo externo, dependência, mock parcial) nunca viram suspeita.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PACKAGE_JSON_TESTE, cliJson, copiarExemplo, criarProjeto } from './ajuda.js';
import { analisarMocks } from '../src/mocks.js';
import { listarArquivos, DIRS_FORA_DO_INVENTARIO } from '../src/util.js';

const CALC = 'export function add(a, b) {\n  return a + b;\n}\n';
const HEAD_TESTE = "import test from 'node:test';\nimport assert from 'node:assert/strict';\n";

function analisar(arquivos, mutantes = [], foco = null) {
  const dir = criarProjeto({ 'package.json': PACKAGE_JSON_TESTE, ...arquivos });
  return analisarMocks({ dir, arquivos: listarArquivos(dir, DIRS_FORA_DO_INVENTARIO), mutantes, foco });
}
const tipos = (r) => r.achados.map((a) => a.tipo);
const suspeitas = (r) => r.achados.filter((a) => a.nivel === 'suspeita');

test('vi.mock do próprio módulo (automock) com chamada direta numa asserção vira suspeita, com as três evidências', () => {
  const r = analisar({
    'src/calc.js': CALC,
    'test/calc.test.js': `${HEAD_TESTE}import * as calc from '../src/calc.js';\nvi.mock('../src/calc.js');\ntest('soma', () => {\n  calc.add.mockReturnValue(3);\n  assert.equal(calc.add(1, 2), 3);\n});\n`,
  });
  const s = suspeitas(r);
  assert.equal(s.length, 1);
  assert.equal(s[0].tipo, 'mock-do-proprio-modulo');
  assert.equal(s[0].arquivo, 'test/calc.test.js');
  assert.equal(s[0].linha, 4);
  assert.equal(s[0].modulo, 'src/calc.js');
  assert.ok(s[0].evidencia.some((l) => /test\/calc\.test\.js:4: vi\.mock/.test(l)));
  assert.ok(s[0].evidencia.some((l) => /test\/calc\.test\.js:3: import \* as calc/.test(l)));
  assert.ok(s[0].evidencia.some((l) => /test\/calc\.test\.js:7: assert\.equal\(calc\.add\(1, 2\), 3\)/.test(l)));
});

test('jest.mock com fábrica e import nomeado, chamado dentro de expect, vira suspeita', () => {
  const r = analisar({
    'src/calc.js': CALC,
    'src/calc.test.js': "import { add } from './calc.js';\njest.mock('./calc.js', () => ({ add: jest.fn(() => 5) }));\ntest('soma', () => {\n  expect(add(2, 3)).toBe(5);\n});\n",
  });
  assert.deepEqual(tipos(r), ['mock-do-proprio-modulo']);
  assert.equal(suspeitas(r).length, 1);
});

test('node:test mock.method com implementação no módulo CommonJS importado, chamado numa asserção, vira suspeita', () => {
  const r = analisar({
    'src/calc.js': 'exports.add = (a, b) => a + b;\n',
    'test/calc.test.js': "const test = require('node:test');\nconst assert = require('node:assert/strict');\nconst calc = require('../src/calc.js');\ntest('soma', (t) => {\n  t.mock.method(calc, 'add', () => 3);\n  assert.equal(calc.add(1, 2), 3);\n});\n",
  });
  assert.equal(suspeitas(r).length, 1);
  assert.equal(suspeitas(r)[0].tipo, 'mock-do-proprio-modulo');
});

test('sinon.stub no módulo importado, com o resultado conferido depois por atribuição, vira suspeita', () => {
  const r = analisar({
    'src/calc.js': 'exports.add = (a, b) => a + b;\n',
    'test/calc.test.js': "const sinon = require('sinon');\nconst calc = require('../src/calc.js');\nit('soma', () => {\n  sinon.stub(calc, 'add').returns(3);\n  const r = calc.add(1, 2);\n  expect(r).to.equal(3);\n});\n",
  });
  assert.equal(suspeitas(r).length, 1);
});

test('falso positivo: mockar a dependência do módulo testado e conferir o módulo testado não é suspeita', () => {
  const r = analisar({
    'src/api.js': 'export async function buscarUsuario(id) {\n  return { id };\n}\n',
    'src/servico.js': "import { buscarUsuario } from './api.js';\nexport async function nome(id) {\n  const u = await buscarUsuario(id);\n  return u.nome.toUpperCase();\n}\n",
    'test/servico.test.js': "import { nome } from '../src/servico.js';\nimport { buscarUsuario } from '../src/api.js';\nvi.mock('../src/api.js');\ntest('nome', async () => {\n  buscarUsuario.mockResolvedValue({ nome: 'ana' });\n  expect(await nome(1)).toBe('ANA');\n  expect(buscarUsuario).toHaveBeenCalledWith(1);\n});\n",
  });
  assert.deepEqual(suspeitas(r), []);
});

test('falso positivo: mock parcial (importOriginal ou requireActual) do próprio módulo não é suspeita', () => {
  const parcial = analisar({
    'src/calc.js': CALC,
    'test/calc.test.js': "import * as calc from '../src/calc.js';\nvi.mock('../src/calc.js', async (importOriginal) => ({ ...(await importOriginal()), pi: 3 }));\ntest('soma', () => {\n  expect(calc.add(1, 2)).toBe(3);\n});\n",
  });
  assert.deepEqual(suspeitas(parcial), []);
  const real = analisar({
    'src/calc.js': CALC,
    'test/calc.test.js': "import * as calc from '../src/calc.js';\njest.mock('../src/calc.js');\nconst real = jest.requireActual('../src/calc.js');\ntest('soma', () => {\n  expect(calc.add(1, 2)).toBe(3);\n});\n",
  });
  assert.deepEqual(suspeitas(real), []);
});

test('falso positivo: spyOn sem trocar a implementação só observa a chamada', () => {
  const r = analisar({
    'src/calc.js': CALC,
    'test/calc.test.js': "import * as calc from '../src/calc.js';\ntest('soma', () => {\n  const espiao = jest.spyOn(calc, 'add');\n  expect(calc.add(1, 2)).toBe(3);\n  expect(espiao).toHaveBeenCalled();\n});\n",
    'test/mock-nativo.test.js': "const calc = require('../src/calc.js');\ntest('x', (t) => {\n  t.mock.method(calc, 'add');\n  assert.equal(calc.add(1, 2), 3);\n});\n",
  });
  assert.deepEqual(suspeitas(r), []);
});

test('falso positivo: módulo mockado que o teste não chama diretamente não é suspeita (só o import e a configuração)', () => {
  const r = analisar({
    'src/calc.js': CALC,
    'test/calc.test.js': "import { add } from '../src/calc.js';\nvi.mock('../src/calc.js');\ntest('x', () => {\n  expect(add).toBeDefined();\n  expect(add).not.toHaveBeenCalled();\n});\n",
  });
  assert.deepEqual(suspeitas(r), []);
});

test('falso positivo: mock de rede, relógio, provedor de IA, módulo externo e sistema de arquivos não gera nenhum achado', () => {
  const r = analisar({
    'src/rel.js': "export async function hoje() {\n  const r = await fetch('https://x.invalid/api');\n  return r.json();\n}\n",
    'test/rel.test.js':
      "import nock from 'nock';\nimport axios from 'axios';\nimport OpenAI from 'openai';\nimport { hoje } from '../src/rel.js';\nvi.mock('openai');\nvi.mock('axios');\nvi.mock('node:fs');\nvi.useFakeTimers();\nvi.setSystemTime(new Date('2026-01-01'));\nvi.stubGlobal('fetch', vi.fn());\nnock('https://x.invalid').get('/api').reply(200, { ok: 1 });\ntest('hoje', async () => {\n  axios.get.mockResolvedValue({ data: 1 });\n  expect(axios.get('/x')).toBeDefined();\n  expect(await hoje()).toEqual({ ok: 1 });\n});\n",
  });
  assert.deepEqual(r.achados, []);
  assert.ok(r.resumo.porClasse.ia >= 1);
  assert.ok(r.resumo.porClasse.rede >= 1);
  assert.ok(r.resumo.porClasse.relogio >= 1);
  assert.ok(r.resumo.porClasse['sistema-de-arquivos'] >= 1);
  assert.equal(r.resumo.arquivosComMock, 1);
});

test('mock dentro de comentário ou de texto não conta', () => {
  const r = analisar({
    'src/calc.js': CALC,
    'test/calc.test.js': "import * as calc from '../src/calc.js';\n// vi.mock('../src/calc.js');\nconst texto = \"vi.mock('../src/calc.js')\";\ntest('x', () => {\n  expect(calc.add(1, 2)).toBe(3);\n});\n",
  });
  assert.deepEqual(r.achados, []);
  assert.equal(r.resumo.mocks, 0);
});

test('com foco (base), só conta o que envolve arquivos alterados', () => {
  const arquivos = {
    'src/calc.js': CALC,
    'src/outro.js': 'export const a = 1;\n',
    'test/calc.test.js': "import * as calc from '../src/calc.js';\nvi.mock('../src/calc.js');\ntest('x', () => {\n  expect(calc.add(1, 2)).toBe(3);\n});\n",
  };
  assert.equal(suspeitas(analisar(arquivos, [], new Set(['src/calc.js']))).length, 1);
  assert.equal(suspeitas(analisar(arquivos, [], new Set(['test/calc.test.js']))).length, 1);
  assert.deepEqual(analisar(arquivos, [], new Set(['src/outro.js'])).achados, []);
});

test('observação: vários testes mockam banco e repositório e nenhum teste de integração existe', () => {
  const mocks = (n) => `import { x } from '../src/${n}.js';\nvi.mock('pg');\nvi.mock('../src/repositorio.js');\ntest('${n}', () => expect(x).toBeDefined());\n`;
  const base = { 'src/repositorio.js': 'export const r = 1;\n', 'src/a.js': 'export const x = 1;\n', 'src/b.js': 'export const x = 2;\n' };
  const r = analisar({ ...base, 'test/a.test.js': mocks('a'), 'test/b.test.js': mocks('b') });
  const obs = r.achados.filter((a) => a.tipo === 'mocks-na-camada-de-integracao');
  assert.equal(obs.length, 1);
  assert.equal(obs[0].nivel, 'observacao');
  assert.deepEqual(suspeitas(r), []);
});

test('falso positivo da camada: teste de integração por nome de pasta, ou teste que usa a camada sem mock, tira a observação', () => {
  const mocks = (n) => `import { x } from '../src/${n}.js';\nvi.mock('pg');\nvi.mock('../src/repositorio.js');\ntest('${n}', () => expect(x).toBeDefined());\n`;
  const base = { 'src/repositorio.js': 'export const r = 1;\n', 'src/a.js': 'export const x = 1;\n', 'src/b.js': 'export const x = 2;\n', 'test/a.test.js': mocks('a'), 'test/b.test.js': mocks('b') };
  const porPasta = analisar({ ...base, 'test/integration/banco.test.js': "test('x', () => {});\n" });
  assert.deepEqual(porPasta.achados.filter((a) => a.tipo === 'mocks-na-camada-de-integracao'), []);
  const semMock = analisar({ ...base, 'test/real.test.js': "import { r } from '../src/repositorio.js';\ntest('real', () => expect(r).toBe(1));\n" });
  assert.deepEqual(semMock.achados.filter((a) => a.tipo === 'mocks-na-camada-de-integracao'), []);
  // um só arquivo com mock de camada não basta para a observação
  const um = analisar({ 'src/repositorio.js': 'export const r = 1;\n', 'src/a.js': 'export const x = 1;\n', 'test/a.test.js': mocks('a') });
  assert.deepEqual(um.achados, []);
});

test('observação: o mock devolve exatamente o valor que a asserção espera; valor trivial não conta', () => {
  const r = analisar({
    'src/s.js': 'export const s = 1;\n',
    'test/s.test.js': "test('a', async () => {\n  repo.buscar.mockResolvedValue('alice-silva');\n  const n = await servico.nome(1);\n  expect(n).toBe('alice-silva');\n});\n",
    'test/t.test.js': "test('b', async () => {\n  repo.buscar.mockResolvedValue(1);\n  const n = await servico.nome(1);\n  expect(n).toBe(1);\n  repo.ok.mockReturnValue('ok');\n  expect(await x()).toBe('ok');\n});\n",
  });
  const t = r.achados.filter((a) => a.tipo === 'mock-tautologico');
  assert.equal(t.length, 1);
  assert.equal(t[0].nivel, 'observacao');
  assert.equal(t[0].arquivo, 'test/s.test.js');
  assert.equal(t[0].linha, 2);
  assert.deepEqual(suspeitas(r), []);
});

test('cruzamento com a prova: defeito sobrevivente em arquivo cujo teste está sob mock vira observação que explica', () => {
  const arquivos = {
    'src/repo.js': 'export const buscar = () => 1;\n',
    'src/servico.js': "import { buscar } from './repo.js';\nexport function total(a) {\n  return buscar() + a;\n}\n",
    'test/servico.test.js': "import { total } from '../src/servico.js';\nvi.mock('../src/repo.js', () => ({ buscar: () => 10 }));\ntest('total', () => {\n  expect(total(1)).toBeGreaterThan(0);\n});\n",
  };
  const vivo = { id: 4, arquivo: 'src/servico.js', linha: 3, troca: '+ por -', resultado: 'não detectado' };
  const r = analisar(arquivos, [vivo]);
  const c = r.achados.filter((a) => a.tipo === 'defeito-sobrevivente-sob-mock');
  assert.equal(c.length, 1);
  assert.equal(c[0].nivel, 'observacao');
  assert.equal(c[0].arquivo, 'src/servico.js');
  assert.ok(c[0].evidencia.some((l) => /defeito #4 em src\/servico\.js:3/.test(l)));
  assert.ok(c[0].evidencia.some((l) => /test\/servico\.test\.js:2: vi\.mock/.test(l)));
  assert.deepEqual(analisar(arquivos, [{ ...vivo, resultado: 'detectado' }]).achados.filter((a) => a.tipo === 'defeito-sobrevivente-sob-mock'), []);
  assert.deepEqual(analisar({ ...arquivos, 'test/servico.test.js': "import { total } from '../src/servico.js';\ntest('total', () => expect(total(1)).toBe(2));\n" }, [vivo]).achados, []);
});

test('cruzamento com a prova: se o módulo do defeito é o próprio mockado, o defeito entra na evidência da suspeita', () => {
  const r = analisar(
    {
      'src/calc.js': CALC,
      'test/calc.test.js': "import * as calc from '../src/calc.js';\nvi.mock('../src/calc.js');\ntest('x', () => {\n  expect(calc.add(1, 2)).toBe(3);\n});\n",
    },
    [{ id: 2, arquivo: 'src/calc.js', linha: 2, troca: '+ por -', resultado: 'não detectado' }],
  );
  assert.equal(r.achados.length, 1);
  assert.equal(r.achados[0].tipo, 'mock-do-proprio-modulo');
  assert.ok(r.achados[0].evidencia.some((l) => /defeito #2 em src\/calc\.js:2 .* sobreviveu/.test(l)));
});

test('Python: patch do módulo e chamada modulo.funcao numa asserção vira suspeita; patch.object também', () => {
  const calc = 'def add(a, b):\n    return a + b\n';
  const r = analisar({
    'calc.py': calc,
    'test_calc.py': "import calc\nfrom unittest.mock import patch\n\n@patch('calc.add')\ndef test_soma(m):\n    m.return_value = 3\n    assert calc.add(1, 2) == 3\n",
    'test_objeto.py': "import calc\nfrom unittest import mock\n\ndef test_soma():\n    with mock.patch.object(calc, 'add', return_value=3):\n        resultado = calc.add(1, 2)\n    assert resultado == 3\n",
  });
  const s = suspeitas(r);
  assert.equal(s.length, 2);
  assert.deepEqual(s.map((x) => x.arquivo).sort(), ['test_calc.py', 'test_objeto.py']);
});

test('Python, falsos positivos: from-import da função real, dependência do módulo, wraps e bibliotecas externas', () => {
  const calc = "import requests\n\ndef add(a, b):\n    return a + b\n\ndef buscar():\n    return requests.get('https://x.invalid').json()\n";
  const r = analisar({
    'calc.py': calc,
    // from-import: o nome importado é a função real, não o atributo trocado
    'test_a.py': "from calc import add\nfrom unittest.mock import patch\n\n@patch('calc.add')\ndef test_x(m):\n    assert add(1, 2) == 3\n",
    // patch de uma dependência do módulo
    'test_b.py': "import calc\nfrom unittest.mock import patch\n\n@patch('calc.requests.get')\ndef test_x(m):\n    m.return_value.json.return_value = {'a': 1}\n    assert calc.buscar() == {'a': 1}\n",
    // wraps: continua chamando o real
    'test_c.py': "import calc\nfrom unittest.mock import patch\n\ndef test_x():\n    with patch('calc.add', wraps=calc.add) as m:\n        assert calc.add(1, 2) == 3\n",
    // bibliotecas externas e relógio
    'test_d.py': "import calc\nfrom unittest.mock import patch\nfrom freezegun import freeze_time\n\n@freeze_time('2026-01-01')\n@patch('requests.get')\ndef test_x(m):\n    assert calc.add(1, 2) == 3\n",
  });
  assert.deepEqual(suspeitas(r), []);
  assert.ok(r.resumo.porClasse.rede >= 1);
  assert.ok(r.resumo.porClasse.relogio >= 1);
});

test('Python: mock de atributo que o módulo não define não é suspeita', () => {
  const r = analisar({
    'calc.py': 'def add(a, b):\n    return a + b\n',
    'test_calc.py': "import calc\nfrom unittest.mock import patch\n\n@patch('calc.nao_existe')\ndef test_x(m):\n    assert calc.nao_existe(1) == 3\n",
  });
  assert.deepEqual(suspeitas(r), []);
});

test('Go: fake de interface só conta; fake de struct do mesmo pacote é observação', () => {
  const r = analisar({
    'go.mod': 'module exemplo\n\ngo 1.22\n',
    'repo.go': 'package exemplo\n\ntype Repositorio interface{ Buscar() int }\n\ntype Servico struct{}\n\nfunc (s Servico) Dobro(r Repositorio) int { return r.Buscar() * 2 }\n',
    'repo_test.go': 'package exemplo\n\nimport "testing"\n\ntype fakeRepositorio struct{}\n\nfunc (fakeRepositorio) Buscar() int { return 2 }\n\ntype fakeServico struct{ Servico }\n\nfunc TestDobro(t *testing.T) {\n\tif (Servico{}).Dobro(fakeRepositorio{}) != 4 {\n\t\tt.Fatal("x")\n\t}\n}\n',
  });
  assert.deepEqual(suspeitas(r), []);
  const obs = r.achados.filter((a) => a.tipo === 'fake-do-proprio-tipo');
  assert.equal(obs.length, 1);
  assert.match(obs[0].descricao, /fakeServico/);
  assert.equal(r.resumo.porEcossistema.go, 2);
});

test('projeto sem testes ou sem nenhum mock: nenhum achado e resumo zerado', () => {
  const r = analisar({ 'src/a.js': 'export const a = 1;\n', 'test/a.test.js': "import { a } from '../src/a.js';\ntest('a', () => assert.equal(a, 1));\n" });
  assert.deepEqual(r.achados, []);
  assert.equal(r.resumo.arquivosDeTeste, 1);
  assert.equal(r.resumo.arquivosComMock, 0);
});

// Ponta a ponta: o exemplo com o teste que substitui o próprio módulo e o exemplo com mocks legítimos.
test('ponta a ponta: o exemplo mock-do-proprio-modulo termina inconclusivo, com a suspeita e o defeito que sobreviveu', { timeout: 240000 }, () => {
  const dir = copiarExemplo('mock-do-proprio-modulo');
  const { codigo, json } = cliJson(['verificar', dir, '--mutantes', '4', '--sem-historico']);
  assert.equal(codigo, 2, JSON.stringify(json?.motivos));
  assert.equal(json.decisao, 'inconclusivo');
  const s = json.independentes.achados.find((a) => a.tipo === 'mock-do-proprio-modulo');
  assert.ok(s, 'a suspeita de mock do próprio módulo deve estar no relatório');
  assert.equal(s.nivel, 'suspeita');
  assert.ok(s.evidencia.some((l) => /sobreviveu/.test(l)), 'o defeito que sobreviveu deve aparecer na evidência');
  assert.ok(json.independentes.mocks.mocks >= 1);
  assert.ok(json.motivos.some((m) => /mock-do-proprio-modulo/.test(m)));
});

test('ponta a ponta: mocks legítimos (dependência trocada, testes que atravessam o código real) são aprovados', { timeout: 240000 }, () => {
  const dir = copiarExemplo('mock-legitimo');
  const { codigo, json } = cliJson(['verificar', dir, '--mutantes', '6', '--sem-historico']);
  assert.equal(json.independentes.suspeitas, 0, JSON.stringify(json.independentes.achados));
  assert.equal(json.independentes.mocks.mocks >= 1, true);
  assert.equal(json.decisao, 'aprovado', JSON.stringify(json.motivos));
  assert.equal(codigo, 0);
});
