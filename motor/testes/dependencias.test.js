// Imports e dependências conferidos no disco e pela toolchain (R6 e R7). Cada regra tem um caso que acha o problema
// e um caso de falso positivo que NÃO pode achar nada: projeto correto não ganha suspeita nem observação falsa.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { EXEMPLOS, cliJson, copiarExemplo, criarProjeto, goExiste, pythonExiste } from './ajuda.js';
import { DIRS_FORA_DO_INVENTARIO, listarArquivos } from '../src/util.js';
import { main } from '../src/cli.js';
import { extrairImportsNode, extrairImportsPython, nomeDoPacote } from '../src/imports.js';
import { mascarar } from '../src/ecossistemas/index.js';
import nodeAdaptador from '../src/ecossistemas/node.js';
import pythonAdaptador from '../src/ecossistemas/python.js';
import {
  achadoDoGo,
  analisarNode,
  analisarPython,
  consultarRegistroDoNpm,
  lerConsultaPython,
  lerDeclaradosPython,
  modulosGo,
} from '../src/dependencias.js';

const PJ = (extra = {}) => JSON.stringify({ name: 'p', version: '0.0.0', private: true, type: 'module', ...extra });
const node = (arquivos, foco = null) => {
  const dir = criarProjeto(arquivos);
  return { dir, ...analisarNode({ dir, arquivos: listarArquivos(dir, DIRS_FORA_DO_INVENTARIO), foco }) };
};
const tipos = (r) => r.achados.map((a) => `${a.nivel}:${a.tipo}`);

test('extrairImportsNode lê import, export from, side-effect, import() e require, e ignora comentários, textos e crase', () => {
  const texto = [
    "import a from 'um';",
    'import { b,',
    "  c } from \"dois\";",
    "import 'tres';",
    "export * from './quatro.js';",
    "const d = require('cinco');",
    "const e = await import('seis');",
    "// import x from 'comentario';",
    "const s = \"import y from 'dentro-de-texto'\";",
    'const t = require(`com-crase`);',
    "const f = Array.from('abc');",
    "const g = obj.require('metodo');",
  ].join('\n');
  const specs = extrairImportsNode(texto, mascarar(texto, nodeAdaptador.lexico)).map((i) => i.spec);
  assert.deepEqual(specs, ['um', 'dois', 'tres', './quatro.js', 'cinco', 'seis']);
});

test('nomeDoPacote: escopo, subcaminho e nomes que não são de pacote', () => {
  assert.equal(nomeDoPacote('lodash/fp'), 'lodash');
  assert.equal(nomeDoPacote('@scope/pkg/dist/x'), '@scope/pkg');
  assert.equal(nomeDoPacote('Nome Com Espaço'), null);
  assert.equal(nomeDoPacote('@scope'), null);
});

test('Node: pacote importado e não declarado é suspeita, com arquivo, linha e a pasta node_modules ausente', () => {
  const r = node({
    'package.json': PJ(),
    'src/a.js': "import { x } from 'pacote-fantasma';\nexport const y = x;\n",
  });
  assert.deepEqual(tipos(r), ['suspeita:dependencia-nao-declarada']);
  const a = r.achados[0];
  assert.equal(a.arquivo, 'src/a.js');
  assert.equal(a.linha, 1);
  assert.equal(a.pacote, 'pacote-fantasma');
  assert.ok(a.evidencia.some((e) => /não há node_modules\/pacote-fantasma instalado/.test(e)));
});

test('Node: com node_modules/<pacote> instalado mas sem declaração, continua suspeita e diz que está instalado', () => {
  const r = node({
    'package.json': PJ(),
    'src/a.js': "import x from 'fantasma-instalado';\n",
    'node_modules/fantasma-instalado/package.json': '{}',
  });
  assert.deepEqual(tipos(r), ['suspeita:dependencia-nao-declarada']);
  assert.ok(r.achados[0].evidencia.some((e) => /dependência transitiva ou fantasma/.test(e)));
});

test('Node, falso positivo: declarado, nativo, escopo, subcaminho, @types, workspace, #interno, alias e crase não geram nada', () => {
  const r = node({
    'package.json': PJ({ dependencies: { lodash: '^4' }, devDependencies: { '@scope/lib': '1', '@types/node': '*' }, imports: { '#interno': './src/x.js' }, workspaces: ['pacotes/*'] }),
    'node_modules/lodash/package.json': '{}',
    'node_modules/@scope/lib/package.json': '{}',
    'pacotes/nucleo/package.json': PJ({ name: '@meu/nucleo' }),
    'tsconfig.json': '{\n  // comentário e vírgula final\n  "compilerOptions": { "paths": { "@app/*": ["src/*"] },},\n}\n',
    'src/x.js': [
      "import _ from 'lodash';",
      "import fp from 'lodash/fp';",
      "import l from '@scope/lib/sub';",
      "import fs from 'node:fs';",
      "import path from 'path';",
      "import p from 'fs/promises';",
      "import n from '@meu/nucleo';",
      "import i from '#interno';",
      "import a from '@app/modelos/usuario';",
      "import u from '@/alias-comum';",
      "import w from 'https://exemplo.invalido/x.js';",
      'import c from `crase-${1}`;',
      "// import f from 'so-comentario';",
      "const t = 'import z from \"so-texto\"';",
      '',
    ].join('\n'),
  });
  assert.deepEqual(r.achados, []);
});

test('Node: o package.json mais acima também declara (monorepo), e um pacote só em peer ou opcional conta como declarado', () => {
  const r = node({
    'package.json': PJ({ dependencies: { raiz: '1' } }),
    'node_modules/raiz/package.json': '{}',
    'pacotes/a/package.json': PJ({ name: 'a', peerDependencies: { par: '1' }, optionalDependencies: { opcional: '1' } }),
    'pacotes/a/src/i.js': "import r from 'raiz';\nimport p from 'par';\nimport o from 'opcional';\n",
  });
  assert.deepEqual(r.achados, []);
});

test('Node: sem nenhum package.json no caminho não há onde declarar e nada é afirmado (vai para os limites)', () => {
  const r = node({ 'src/a.js': "import x from 'qualquer-coisa';\n" });
  assert.deepEqual(r.achados, []);
  assert.ok(r.limites.some((l) => /sem nenhum package\.json/.test(l)));
});

test('Node: tsconfig que não dá para ler deixa o pacote não declarado como observação, nunca suspeita', () => {
  const r = node({ 'package.json': PJ(), 'tsconfig.json': '{ isto não é json', 'src/a.ts': "import x from 'talvez-alias';\n" });
  assert.deepEqual(tipos(r), ['observacao:dependencia-nao-resolvida']);
});

test('Node: declarado em dependencies ou devDependencies e importado, mas não instalado, é observação (e peer ou opcional não)', () => {
  const r = node({
    'package.json': PJ({ dependencies: { 'nao-instalada': '1' }, devDependencies: { 'dev-nao-instalada': '1' }, peerDependencies: { par: '1' }, optionalDependencies: { opcional: '1' } }),
    'src/a.js': "import a from 'nao-instalada';\nimport b from 'dev-nao-instalada';\nimport c from 'par';\nimport d from 'opcional';\n",
  });
  assert.deepEqual(tipos(r).sort(), ['observacao:dependencia-nao-instalada', 'observacao:dependencia-nao-instalada']);
  assert.deepEqual(r.achados.map((a) => a.pacote).sort(), ['dev-nao-instalada', 'nao-instalada']);
});

test('Node: import relativo para arquivo que não existe é suspeita comprovada; o que existe (ts, index, json, extensão trocada) não', () => {
  const r = node({
    'package.json': PJ(),
    'src/a.js': [
      "import './sumiu.js';",
      "import b from './b.js';",
      "import c from './pasta';",
      "import d from './dados.json';",
      "import e from './tipado.js';",
      "import f from '../fora.js';",
      "import g from './dist/gerado.js';",
      '',
    ].join('\n'),
    'src/b.js': 'export default 1;\n',
    'src/pasta/index.js': 'export default 2;\n',
    'src/dados.json': '{}',
    'src/tipado.ts': 'export default 3;\n',
    'fora.js': 'export default 4;\n',
  });
  assert.deepEqual(tipos(r), ['suspeita:import-relativo-inexistente']);
  assert.equal(r.achados[0].linha, 1);
  assert.match(r.achados[0].descricao, /\.\/sumiu\.js/);
});

test('Node: com foco só os arquivos da alteração são lidos', () => {
  const arquivos = { 'package.json': PJ(), 'src/velho.js': "import x from 'fantasma-velho';\n", 'src/novo.js': "import y from 'fantasma-novo';\n" };
  const r = node(arquivos, new Set(['src/novo.js']));
  assert.deepEqual(r.achados.map((a) => a.pacote), ['fantasma-novo']);
});

test('Python: lê imports de nível superior, ignora comentários, textos, imports indentados e aceita import relativo', () => {
  const texto = [
    'import os, sys as s',
    'from json import loads',
    'from .modelos import Usuario',
    'from . import util',
    '# import comentado',
    '"""import dentro de docstring"""',
    'def f():',
    '    import dentro_de_funcao',
    '',
  ].join('\n');
  const imps = extrairImportsPython(mascarar(texto, pythonAdaptador.lexico));
  assert.deepEqual(imps.map((i) => `${'.'.repeat(i.nivel)}${i.modulo}`), ['os', 'sys', 'json', '.modelos', '.']);
});

const CONSULTA = {
  stdlib: new Set(['os', 'sys', 'json', 'unittest', '__future__', 'pathlib']),
  distribuicoes: new Map([['yaml', ['PyYAML']], ['numpy', ['numpy']]]),
};
const py = (arquivos, consulta = CONSULTA, foco = null) => {
  const dir = criarProjeto(arquivos);
  return { dir, ...analisarPython({ dir, arquivos: listarArquivos(dir, DIRS_FORA_DO_INVENTARIO), foco, consulta }) };
};

test('Python: import relativo para módulo que não existe é suspeita; o que existe não', () => {
  const r = py({
    'pacote/__init__.py': '',
    'pacote/a.py': 'from .b import x\nfrom .sumiu import y\nfrom . import b\n',
    'pacote/b.py': 'x = 1\n',
  });
  assert.deepEqual(tipos(r), ['suspeita:import-relativo-inexistente']);
  assert.equal(r.achados[0].linha, 2);
});

test('Python: yaml e PyYAML é observação (mapeamento incerto), nunca suspeita; instalada e não declarada também', () => {
  const r = py({ 'requirements.txt': 'requests\n', 'app.py': 'import yaml\nimport numpy\nimport requests\nimport desconhecido\n' });
  assert.ok(r.achados.every((a) => a.nivel === 'observacao'), JSON.stringify(r.achados));
  const por = Object.fromEntries(r.achados.map((a) => [a.pacote, a.descricao]));
  assert.deepEqual(Object.keys(por).sort(), ['desconhecido', 'numpy', 'yaml']);
  assert.match(por.yaml, /instalado como "PyYAML"/);
  assert.match(por.desconhecido, /nenhum manifesto declara/);
});

test('Python, falso positivo: stdlib, módulo local, pacote local, src/, declarado (requirements, pyproject, setup.cfg) e distribuição declarada não geram nada', () => {
  const r = py({
    'requirements.txt': '# comentário\nrequests==2.0\n-r extras.txt\nPyYAML>=6 ; python_version > "3"\n',
    'extras.txt': 'flask[async]\n',
    'pyproject.toml': '[project]\nname = "p"\ndependencies = [\n  "httpx>=0.27",\n  "rich",\n]\n[project.optional-dependencies]\nteste = ["pytest"]\n[tool.poetry.dependencies]\npython = "^3.10"\ntoml = "*"\n',
    'setup.cfg': '[options]\ninstall_requires =\n    click\n    jinja2>=3\n',
    'app.py': [
      'from __future__ import annotations',
      'import os, json',
      'import requests, flask, httpx, rich, pytest, toml, click, jinja2',
      'import yaml',
      'import modulo_local',
      'import pacote_local.interno',
      'import so_em_src',
      '',
    ].join('\n'),
    'modulo_local.py': 'x = 1\n',
    'pacote_local/__init__.py': '',
    'pacote_local/interno.py': 'x = 1\n',
    'src/so_em_src.py': 'x = 1\n',
  });
  assert.deepEqual(r.achados, []);
});

test('Python: sem a consulta ao Python, os módulos de terceiros viram uma única observação, nunca suspeita nem uma por módulo', () => {
  const r = py({ 'a.py': 'import os\nimport json\nimport requests\n' }, { stdlib: null, distribuicoes: null, erro: 'sem python' });
  assert.deepEqual(tipos(r), ['observacao:python-nao-consultado']);
  assert.match(r.achados[0].descricao, /sem python/);
});

test('lerDeclaradosPython normaliza nomes e acusa setup.py como não interpretado', () => {
  const dir = criarProjeto({ 'requirements-dev.txt': 'My_Package==1\n', 'setup.py': 'from setuptools import setup\nsetup()\n' });
  const d = lerDeclaradosPython(dir, ['requirements-dev.txt', 'setup.py']);
  assert.ok(d.nomes.has('my-package'));
  assert.ok(d.incertos.some((t) => /setup\.py não é interpretado/.test(t)));
});

test('lerConsultaPython só aceita a resposta inteira e a última linha como JSON', () => {
  const ok = lerConsultaPython({ codigo: 0, saida: 'aviso qualquer\n{"v":"3.12.1","stdlib":["os"],"dists":{"yaml":["PyYAML"]}}\n' });
  assert.ok(ok.stdlib.has('os'));
  assert.deepEqual(ok.distribuicoes.get('yaml'), ['PyYAML']);
  assert.match(lerConsultaPython({ codigo: 1, saida: '' }).erro, /não respondeu/);
  assert.match(lerConsultaPython({ codigo: 0, saida: 'lixo' }).erro, /não pôde ser lida/);
  assert.match(lerConsultaPython(null).erro, /não respondeu/);
});

test('consultarRegistroDoNpm: confirma, 404 e resposta indeterminada ficam separados, e nome inseguro nem é consultado', async () => {
  const comandos = [];
  const respostas = {
    existe: { codigo: 0, saida: 'existe\n' },
    inventado: { codigo: 1, saida: 'npm error code E404\nnpm error 404 Not Found - GET https://registry.npmjs.org/inventado\n' },
    'sem-rede': { codigo: 1, saida: 'npm error code ENOTFOUND\n' },
  };
  const pacotes = new Map([['existe', {}], ['inventado', {}], ['sem-rede', {}], ['Nome;perigoso', {}], ['local', { declarado: { versao: 'file:../local' } }]]);
  const r = await consultarRegistroDoNpm(pacotes, async (comando) => {
    comandos.push(comando);
    return { ...respostas[comando.split(' ')[2]], registro: '001' };
  });
  assert.deepEqual(comandos, ['npm view existe name', 'npm view inventado name', 'npm view sem-rede name']);
  assert.deepEqual(Object.fromEntries(r.respostas.map((x) => [x.pacote, x.existe])), { existe: true, inventado: false, 'sem-rede': null });
});

test('consultarRegistroDoNpm: tempo esgotado ou erro de execução nunca é "não existe"', async () => {
  const r = await consultarRegistroDoNpm(new Map([['a', {}], ['b', {}]]), async (comando) =>
    comando.includes(' a ') ? { codigo: null, tempoEsgotado: true, saida: 'E404' } : { codigo: 1, erroDeExecucao: 'falhou', saida: '404 Not Found' });
  assert.deepEqual(r.respostas.map((x) => x.existe), [null, null]);
});

function capturar() {
  const saida = { out: '', err: '' };
  return { saida, io: { stdout: { write: (t) => (saida.out += t) }, stderr: { write: (t) => (saida.err += t), isTTY: false }, stdin: { isTTY: false } } };
}

test('sem --consultar-registro o motor nunca roda "npm view"; com a opção roda, registra a resposta e 404 vira suspeita', async () => {
  const dir = copiarExemplo('dependencia-nao-declarada');
  const executar = (vistos, resposta) => async (comando, o) => {
    vistos.push(comando);
    if (comando.startsWith('npm view')) return { comando, codigo: 1, sinal: null, tempoEsgotado: false, naoExecutavel: false, erroDeExecucao: null, duracaoMs: 1, saida: resposta, truncada: false };
    const { executar: real } = await import('../src/executar.js');
    return real(comando, o);
  };
  const sem = [];
  const a = capturar();
  await main(['verificar', dir, '--sem-prova', '--json', '--saida', path.join(dir, '..', 's1')], a.io, { executar: executar(sem, '') });
  assert.deepEqual(sem.filter((c) => c.startsWith('npm view')), []);
  assert.equal(JSON.parse(a.saida.out).independentes.dependencias.registro, null);

  const com = [];
  const b = capturar();
  await main(['verificar', dir, '--sem-prova', '--consultar-registro', '--json', '--saida', path.join(dir, '..', 's2')], b.io, { executar: executar(com, 'npm error code E404\nnpm error 404 Not Found') });
  assert.deepEqual(com.filter((c) => c.startsWith('npm view')), ['npm view formatador-de-moeda-brasil-xyz name']);
  const j = JSON.parse(b.saida.out);
  assert.equal(j.independentes.dependencias.registro.respostas[0].existe, false);
  assert.ok(j.independentes.dependencias.registro.respostas[0].execucao, 'a resposta registra a execução');
  assert.ok(j.independentes.achados.some((x) => x.tipo === 'pacote-inexistente-no-registro' && x.nivel === 'suspeita'));
  assert.ok(j.execucoes.some((x) => x.tipo === 'registro-npm'));
});

test('--consultar-registro e --gerador só valem no verificar', () => {
  const r = cliJson(['investigar', path.join(EXEMPLOS, 'correto'), '--consultar-registro']);
  assert.equal(r.codigo, 3);
  assert.match(r.stderr, /só vale no comando "verificar"/);
});

test('achadoDoGo: compilação que falha é suspeita; vet é observação; falha de dependência ou de ferramenta nunca é suspeita', () => {
  const saida = (codigo, texto) => ({ resultado: { codigo, saida: texto, tempoEsgotado: false, naoExecutavel: false, erroDeExecucao: null } });
  assert.equal(achadoDoGo({ ferramenta: 'build', modulo: '', ...saida(0, '') }), null);
  const build = achadoDoGo({ ferramenta: 'build', modulo: '', ...saida(1, './a.go:3:2: undefined: x\n') });
  assert.equal(build.tipo, 'go-nao-compila');
  assert.equal(build.nivel, 'suspeita');
  assert.deepEqual(build.evidencia, ['./a.go:3:2: undefined: x']);
  assert.equal(achadoDoGo({ ferramenta: 'vet', modulo: 'svc', ...saida(1, 'a.go:5: Printf format %d') }).nivel, 'observacao');
  assert.equal(achadoDoGo({ ferramenta: 'build', modulo: '', ...saida(1, 'go: downloading x\nlookup proxy.golang.org: no such host') }).nivel, 'observacao');
  assert.equal(achadoDoGo({ ferramenta: 'build', modulo: '', resultado: { codigo: 127, saida: '', naoExecutavel: true } }).nivel, 'observacao');
  assert.equal(achadoDoGo({ ferramenta: 'build', modulo: '', resultado: { codigo: null, saida: '', tempoEsgotado: true } }).nivel, 'observacao');
  assert.equal(achadoDoGo({ ferramenta: 'build', modulo: '', bloqueio: 'sem docker' }).nivel, 'observacao');
  assert.deepEqual(modulosGo(['go.mod', 'svc/go.mod', 'a.go']), ['', 'svc']);
});

test('exemplo dependencia-nao-declarada: inconclusivo (2) com a suspeita, mesmo com testes e prova passando', () => {
  const r = cliJson(['verificar', copiarExemplo('dependencia-nao-declarada')]);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo');
  assert.equal(r.json.prova.resumo.naoDetectados, 0);
  assert.equal(r.json.independentes.suspeitas, 1);
  assert.equal(r.json.independentes.achados[0].tipo, 'dependencia-nao-declarada');
  assert.ok(r.json.motivos.some((m) => /suspeita\(s\).*dependencia-nao-declarada/.test(m)));
  assert.equal(r.json.independentes.dependencias.registro, null);
});

test('exemplo import-relativo-inexistente: inconclusivo (2) com a suspeita e o arquivo e a linha', () => {
  const r = cliJson(['verificar', copiarExemplo('import-relativo-inexistente')]);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  const a = r.json.independentes.achados[0];
  assert.deepEqual([a.tipo, a.nivel, a.arquivo, a.linha], ['import-relativo-inexistente', 'suspeita', 'src/extra.js', 1]);
});

test('falsos positivos: o projeto correto, o do Python, o do Go e o monorepo não ganham nenhum achado e continuam aprovados', { skip: !pythonExiste() || !goExiste() }, () => {
  for (const nome of ['correto', 'verificacoes-ok', 'python-unittest', 'go-correto', 'monorepo-aprovado']) {
    // O comando detectado do python-unittest é pytest, que não vem com o Python (a CI não o instala): o exemplo é unittest.
    const extra = nome === 'python-unittest' ? ['--comando', 'python -m unittest'] : [];
    const r = cliJson(['verificar', copiarExemplo(nome), ...extra]);
    assert.equal(r.codigo, 0, `${nome}: ${r.stdout}${r.stderr}`);
    assert.equal(r.json.decisao, 'aprovado', nome);
    assert.deepEqual(r.json.independentes.achados, [], nome);
  }
});

test('Go: go build e go vet rodam pela toolchain, ficam registrados como evidência e passam em projeto correto', { skip: !goExiste() }, () => {
  const r = cliJson(['verificar', copiarExemplo('go-correto'), '--mutantes', '2']);
  const go = r.json.independentes.dependencias.go;
  assert.deepEqual(go.map((g) => [g.ferramenta, g.codigoDeSaida, g.situacao]), [['build', 0, 'ok'], ['vet', 0, 'ok']]);
  const tipos2 = r.json.execucoes.map((e) => e.tipo);
  assert.ok(tipos2.includes('go-build') && tipos2.includes('go-vet'));
});

test('Python: a biblioteca padrão vem do Python do projeto (consulta registrada) e um import não resolvido é só observação', { skip: !pythonExiste() }, () => {
  const proj = criarProjeto({
    'calc.py': 'import yaml\n\ndef soma(a, b):\n    return a + b\n',
    'test_calc.py': 'import unittest\nfrom calc import soma\n\n\nclass T(unittest.TestCase):\n    def test_soma(self):\n        self.assertEqual(soma(2, 3), 5)\n\n\nif __name__ == "__main__":\n    unittest.main()\n',
    'pyproject.toml': '[project]\nname = "p"\nversion = "0"\n',
  });
  const r = cliJson(['verificar', proj, '--sem-prova']);
  assert.ok(r.json.execucoes.some((e) => e.tipo === 'consulta-python'));
  const py2 = r.json.independentes.dependencias.python;
  assert.equal(py2.consultado, true);
  const achado = r.json.independentes.achados.filter((a) => a.tipo === 'import-python-nao-resolvido');
  assert.ok(achado.every((a) => a.nivel === 'observacao'));
  assert.ok(!r.json.independentes.achados.some((a) => a.nivel === 'suspeita'));
});
