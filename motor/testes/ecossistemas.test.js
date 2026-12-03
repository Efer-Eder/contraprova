import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ADAPTADORES, GENERICO, adaptadorDoArquivo, mascarar, reconhecerPeloNome, validarAdaptador } from '../src/ecossistemas/index.js';
import go from '../src/ecossistemas/go.js';
import node from '../src/ecossistemas/node.js';
import python from '../src/ecossistemas/python.js';
import { investigar } from '../src/investigar.js';
import { candidatosDoTexto } from '../src/provar.js';
import { procurarSinais } from '../src/sinais.js';
import { montarAmbiente } from '../src/executar.js';
import { EXEMPLOS, PACKAGE_JSON_TESTE, cliJson, criarProjeto, goExiste, pastaTemporaria, pythonExiste } from './ajuda.js';

const comGo = { skip: goExiste() ? false : 'o go não está no PATH desta máquina: este teste não pôde rodar.' };
const comPython = { skip: pythonExiste() ? false : 'Python não está instalado nesta máquina: este teste não pôde rodar.' };
const ex = (nome) => path.join(EXEMPLOS, nome);

// Contrato

test('contrato: todo adaptador registrado, e o genérico, tem os campos obrigatórios com os tipos certos', () => {
  assert.deepEqual(ADAPTADORES.map((a) => a.id), ['node', 'python', 'go']);
  for (const a of [...ADAPTADORES, GENERICO]) assert.deepEqual(validarAdaptador(a), [], a.id);
  assert.equal(new Set(ADAPTADORES.map((a) => a.id)).size, ADAPTADORES.length, 'ids repetidos');
  const extensoes = ADAPTADORES.flatMap((a) => a.extensoes);
  assert.equal(new Set(extensoes).size, extensoes.length, 'a mesma extensão em dois adaptadores');
});

test('contrato: o validador acusa campo faltando, tipo errado e capacidade sem função', () => {
  const quebrado = { ...go, id: 3, extensoes: ['go'], mutacoes: [{ re: /a/, para: 'b' }], validarSintaxe: undefined };
  const problemas = validarAdaptador(quebrado).join(' | ');
  assert.match(problemas, /"id" deveria ser string/);
  assert.match(problemas, /começam com ponto/);
  assert.match(problemas, /RegExp global/);
  assert.match(problemas, /sem a função "validarSintaxe"/);
  const semFuncao = Object.fromEntries(Object.entries(go).filter(([k]) => k !== 'detectar'));
  assert.match(validarAdaptador(semFuncao).join(' | '), /"detectar" deveria ser function/);
});

test('o genérico não faz inventário, prova nem sinais, e só executa', () => {
  assert.deepEqual(GENERICO.capacidades, { inventario: false, execucao: true, prova: false, validacaoDeSintaxe: false, sinais: false, comparacao: false });
  assert.equal(GENERICO.mutacoes.length, 0);
  assert.equal(GENERICO.contarTestesExecutados('=== RUN TestX\n3 tests'), null);
  assert.equal(adaptadorDoArquivo('src/lib.rs'), null);
  assert.equal(adaptadorDoArquivo('main.go'), go);
  assert.equal(adaptadorDoArquivo('a/b.d/c'), null);
});

test('ecossistemas só reconhecidos pelo nome do arquivo marcador na raiz', () => {
  const nomes = (arquivos) => reconhecerPeloNome(arquivos).map((r) => `${r.id}:${r.marcador}`);
  assert.deepEqual(nomes(['Cargo.toml', 'src/lib.rs']), ['rust:Cargo.toml']);
  assert.deepEqual(nomes(['pom.xml']), ['java:pom.xml']);
  assert.deepEqual(nomes(['build.gradle.kts']), ['java:build.gradle.kts']);
  assert.deepEqual(nomes(['App.csproj']), ['dotnet:App.csproj']);
  assert.deepEqual(nomes(['Solucao.sln']), ['dotnet:Solucao.sln']);
  assert.deepEqual(nomes(['composer.json']), ['php:composer.json']);
  assert.deepEqual(nomes(['Gemfile']), ['ruby:Gemfile']);
  assert.deepEqual(nomes(['pubspec.yaml']), ['dart:pubspec.yaml']);
  assert.deepEqual(nomes(['Package.swift']), ['swift:Package.swift']);
  assert.deepEqual(nomes(['mix.exs']), ['elixir:mix.exs']);
  assert.deepEqual(nomes(['build.sbt']), ['scala:build.sbt']);
  assert.deepEqual(nomes(['CMakeLists.txt']), ['cpp:CMakeLists.txt']);
  assert.deepEqual(nomes(['Makefile']), ['cpp:Makefile']);
  assert.deepEqual(nomes(['sub/Cargo.toml', 'LEIAME.md']), [], 'só a raiz conta');
});

// Mascarador genérico

test('mascarador genérico com as regras do Go: //, bloco, "...", `...` e rune', () => {
  const crase = '`';
  const texto = [
    'x := "a // b" // comentário com "aspas"',
    '/* bloco',
    '   com + dentro */ y := \'+\'',
    `z := ${crase}cru "// \\${crase} + 1`,
    'w := 1 + 2',
  ].join('\n');
  const m = mascarar(texto, go.lexico);
  assert.equal(m.length, texto.length);
  assert.equal(m.split('\n').length, texto.split('\n').length);
  const [l1, l2, l3, l4, l5] = m.split('\n');
  assert.equal(l1.trim(), 'x := "      "');
  assert.equal(l2.trim(), '');
  assert.match(l3, /^\s+y := ' '$/);
  assert.equal(l4, `z := ${crase}${' '.repeat(9)}${crase} + 1`);
  assert.equal(l5, 'w := 1 + 2');
});

test('mascarador: texto bruto do Go não escapa com barra invertida, texto comum escapa', () => {
  const bruto = 'a := `c:\\dir\\` + "x"';
  assert.equal(mascarar(bruto, go.lexico), 'a := `       ` + " "');
  const comum = 'a := "q\\"r" + b';
  assert.equal(mascarar(comum, go.lexico), 'a := "    " + b');
});

test('o mascarador do Node.js e o do Python se comportam como antes', () => {
  assert.equal(mascarar("a = `x\ny` + 'p' // z", node.lexico), "a = ` \n ` + ' '     ");
  assert.equal(mascarar('s = """doc\nmais""" + "b" # c', python.lexico), 's = """   \n    """ + " "    ');
});

// Go

test('Go: arquivos de teste e inventário (testes, ignorados, asserções)', () => {
  assert.equal(go.ehArquivoDeTeste('pkg/calc_test.go'), true);
  assert.equal(go.ehArquivoDeTeste('pkg/calc.go'), false);
  const texto = [
    'package calc',
    'import ("testing"; "github.com/stretchr/testify/assert")',
    'func TestA(t *testing.T) {',
    '  if Soma(1, 2) != 3 { t.Errorf("x") }',
    '  t.Fatal("y")',
    '}',
    'func TestB(t *testing.T) {',
    '  t.Skip("depois")',
    '  assert.Equal(t, 1, 1)',
    '  require.NoError(t, nil)',
    '}',
    'func TestC(t *testing.T) { Soma(1, 1) }',
    '// func TestD(t *testing.T) { t.Error("comentado") }',
    'func BenchmarkE(b *testing.B) {}',
    'func TestMain(m *testing.M) {}',
  ].join('\n');
  const a = go.analisarArquivoDeTeste(texto);
  assert.equal(a.testes, 3);
  assert.equal(a.ignorados, 1);
  assert.equal(a.assercoes, 4);
  assert.equal(go.analisarArquivoDeTeste('func TestSo(t *testing.T) { Soma(1, 1) }').assercoes, 0);
});

test('Go: comando de teste, detecção e pastas de código', () => {
  const dir = criarProjeto({ 'go.mod': 'module x\n\ngo 1.21\n', 'a.go': 'package a\n', 'a_test.go': 'package a\n' });
  const inv = investigar(dir);
  assert.deepEqual(inv.ecossistemas, ['go']);
  assert.equal(inv.comandoDeTeste.comando, 'go test -v ./...');
  assert.equal(inv.ecossistemaDoComando, 'go');
  assert.equal(inv.totais.arquivosDeTeste, 1);
  assert.deepEqual(go.pastasDeFonte(dir), ['.']);
  const semTeste = investigar(criarProjeto({ 'go.mod': 'module x\n', 'a.go': 'package a\n' }));
  assert.deepEqual(semTeste.ecossistemas, ['go']);
  assert.equal(semTeste.comandoDeTeste, null);
  assert.ok(semTeste.observacoes.some((o) => /sem arquivos \*_test\.go/.test(o)));
});

test('Go: contagem de testes executados pelas linhas "=== RUN"', () => {
  const saida = '=== RUN   TestA\n--- PASS: TestA (0.00s)\n=== RUN   TestB\n=== RUN   TestB/sub\nPASS\nok  \tx\t0.1s\n';
  assert.equal(go.contarTestesExecutados(saida), 3);
  assert.equal(go.contarTestesExecutados('?   \tx\t[no test files]\n'), 0);
  assert.equal(go.contarTestesExecutados('ok  \tx\t0.1s [no tests to run]\n'), 0);
  assert.equal(go.contarTestesExecutados('# x\nsyntax error: unexpected }\n'), null);
});

test('Go: trocas de operadores validadas, sem ++, +=, -=, textos nem comentários', () => {
  const texto = [
    'func f(a, b int, ok bool) int {',
    '\ta++',
    '\ta += 1',
    '\tb -= 1',
    '\ts := "x + y == z && true"',
    '\t// a == b',
    '\tif a == b && a < b || !ok {',
    '\t\treturn a + b - 1',
    '\t}',
    '\treturn 0',
    '}',
  ].join('\n');
  const trocas = candidatosDoTexto(texto, go).map((c) => `${c.linha}:${c.de.trim()}>${c.para.trim()}`);
  assert.deepEqual(trocas, ['7:==>!=', '7:&&>||', '7:<>>=', '7:||>&&', '8:+>-', '8:->+']);
  const trueFalse = candidatosDoTexto('func g() bool { return true }\nvar x = a != b', go).map((c) => `${c.de}>${c.para}`);
  assert.deepEqual(trueFalse, ['true>false', '!=>==']);
});

test('Go: sinais de implementação incompleta', () => {
  const dir = criarProjeto({
    'go.mod': 'module x\n',
    'a.go': [
      'package a',
      'func A() int { panic("not implemented") }',
      'func B() int { panic("TODO") }',
      'func C() {}',
      '// TODO: terminar',
      'func D() int { return 1 }',
      'var msg = "panic(\\"not implemented\\")"',
      'type FakeRepo struct{}',
    ].join('\n'),
    'a_test.go': 'package a\nfunc TestA(t *testing.T) { panic("not implemented") }\n',
  });
  const s = procurarSinais(dir, ['a.go', 'a_test.go', 'go.mod']);
  const por = (tipo) => s.itens.filter((i) => i.tipo === tipo).map((i) => i.linha);
  assert.deepEqual(por('nao-implementado'), [2, 3]);
  assert.deepEqual(por('corpo-vazio'), [4]);
  assert.deepEqual(por('marcador'), [5]);
  assert.deepEqual(por('nome-suspeito'), [8]);
  assert.ok(s.itens.every((i) => i.arquivo === 'a.go'));
});

test('Go: padrões de carga e de ambiente', () => {
  const casos = [
    './calc.go:3:9: syntax error: unexpected newline',
    './calc.go:4:2: undefined: Foo',
    './calc.go:5:9: cannot use "a" (untyped string constant) as int value',
    './calc.go:5:2: declared and not used: x',
    '"os" imported and not used',
    'FAIL\tx [build failed]',
    'FAIL\tx [setup failed]',
  ];
  for (const c of casos) assert.ok(go.sinaisDeCarga.some((re) => re.test(c)), c);
  const ambiente = [
    'go: cannot find main module',
    'pattern ./...: directory prefix . does not contain main module or its selected dependencies',
    "go: go.mod file not found in current directory or any parent directory; see 'go help modules'",
    'no required module provides package x',
    'missing go.sum entry for module',
    'go: command not found',
  ];
  for (const c of ambiente) assert.ok(go.sinaisDeFalhaDeAmbiente.some((re) => re.test(c)), c);
  assert.ok(!go.sinaisDeCarga.some((re) => re.test('--- FAIL: TestA\n    calc_test.go:9: Soma(2, 3) = 1, quero 5')));
});

test('Go: validarSintaxe com o gofmt', comGo, () => {
  const dir = criarProjeto({ 'ok.go': 'package a\nfunc A() int { return 1 }\n', 'ruim.go': 'package a\nfunc A() int { return 1 +* }\n', 'tipo.go': 'package a\nfunc A(a, b string) string { return a - b }\n' });
  assert.deepEqual(go.validarSintaxe(path.join(dir, 'ok.go')), { valido: true });
  const ruim = go.validarSintaxe(path.join(dir, 'ruim.go'));
  assert.equal(ruim.valido, false);
  assert.match(ruim.trecho, /ruim\.go/);
  // Erro de tipo não é erro de sintaxe: quem pega é a execução.
  assert.deepEqual(go.validarSintaxe(path.join(dir, 'tipo.go')), { valido: true });
  assert.equal(go.validarSintaxe(path.join(dir, 'LEIAME.md')), null);
});

test('Go: o ambiente filtrado repassa as variáveis do Go, sem repassar proxy nem flags', () => {
  const antes = { GOCACHE: process.env.GOCACHE, GOPROXY: process.env.GOPROXY, GOFLAGS: process.env.GOFLAGS };
  process.env.GOCACHE = 'x';
  process.env.GOPROXY = 'https://usuario:senha@exemplo.invalid';
  process.env.GOFLAGS = '-mod=mod';
  try {
    const { env } = montarAmbiente();
    assert.equal(env.GOCACHE, 'x');
    assert.equal(env.GOPROXY, undefined);
    assert.equal(env.GOFLAGS, undefined);
  } finally {
    for (const [k, v] of Object.entries(antes)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

// Node.js e Python

test('Node.js: validarSintaxe usa node --check e só vale para js, mjs e cjs', () => {
  const dir = criarProjeto({ 'ok.js': 'export const a = 1;\n', 'ruim.js': 'const = ;\n', 'x.ts': 'const = ;\n' });
  assert.deepEqual(node.validarSintaxe(path.join(dir, 'ok.js')), { valido: true });
  const ruim = node.validarSintaxe(path.join(dir, 'ruim.js'));
  assert.equal(ruim.valido, false);
  assert.match(ruim.trecho, /SyntaxError/);
  assert.equal(node.validarSintaxe(path.join(dir, 'x.ts')), null);
});

test('Node.js: contagem de testes do node:test, do jest e do vitest', () => {
  assert.equal(node.contarTestesExecutados('# tests 5\n# pass 5\n'), 5);
  assert.equal(node.contarTestesExecutados('ℹ tests 7\nℹ pass 7\n'), 7);
  assert.equal(node.contarTestesExecutados('Tests:       1 failed, 2 passed, 3 total\nTime: 1s\n'), 3);
  assert.equal(node.contarTestesExecutados(' Test Files  1 passed (1)\n      Tests  1 failed | 2 passed (3)\n'), 3);
  assert.equal(node.contarTestesExecutados('nada que ler'), null);
});

test('Python: contagem de testes do pytest e do unittest', () => {
  assert.equal(python.contarTestesExecutados('===== 3 passed in 0.02s ====='), 3);
  assert.equal(python.contarTestesExecutados('=== 1 failed, 2 passed, 1 skipped in 0.1s ==='), 3);
  assert.equal(python.contarTestesExecutados('4 passed, 1 warning in 0.5s'), 4);
  assert.equal(python.contarTestesExecutados('Ran 5 tests in 0.001s\n\nOK'), 5);
  assert.equal(python.contarTestesExecutados('no tests ran in 0.01s'), null);
});

test('Python: validarSintaxe compila sem gravar nada', comPython, () => {
  const dir = criarProjeto({ 'ok.py': 'def f():\n    return 1\n', 'ruim.py': 'def f(:\n    return 1\n' });
  assert.deepEqual(python.validarSintaxe(path.join(dir, 'ok.py')), { valido: true });
  const ruim = python.validarSintaxe(path.join(dir, 'ruim.py'));
  assert.equal(ruim.valido, false);
  assert.match(ruim.trecho, /SyntaxError/);
  assert.equal(fs.existsSync(path.join(dir, '__pycache__')), false);
});

test('Python: prefere o Python do ambiente virtual do projeto, com aspas se o caminho tem espaço', () => {
  const dir = path.join(pastaTemporaria('cp-venv-'), 'meu projeto');
  for (const rel of ['.venv/Scripts/python.exe', '.venv/bin/python']) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), '');
  }
  const r = python.ajustarComando('python -m pytest', dir);
  assert.match(r.comando, /^".*\.venv.*python(?:\.exe)?" -m pytest$/);
  assert.match(r.origem, /ambiente virtual do projeto \(\.venv\//);
  const semEspaco = path.join(pastaTemporaria('cp-venv2-'), 'p');
  fs.mkdirSync(path.join(semEspaco, 'venv', 'bin'), { recursive: true });
  fs.mkdirSync(path.join(semEspaco, 'venv', 'Scripts'), { recursive: true });
  fs.writeFileSync(path.join(semEspaco, 'venv', 'bin', 'python'), '');
  fs.writeFileSync(path.join(semEspaco, 'venv', 'Scripts', 'python.exe'), '');
  const r2 = python.ajustarComando('python -m pytest', semEspaco);
  assert.match(r2.comando, /^[^"]*venv[^"]*python(?:\.exe)? -m pytest$/);
  // Só o comando padrão troca de Python: o que a pessoa escreveu fica como está (fora a escolha do python3).
  assert.match(python.ajustarComando('python -m unittest', dir).comando, /^python3? -m unittest$/);
  assert.equal(python.ajustarComando('npm test', dir).comando, 'npm test');
});

// Unidades de monorepo e ecossistemas reconhecidos

test('monorepo: descobre as unidades com ecossistema e comando, sem executar nada', () => {
  const inv = investigar(ex('monorepo-simples'));
  assert.deepEqual(inv.monorepo.marcadoresNaRaiz, ['package.json (workspaces)']);
  assert.deepEqual(
    inv.monorepo.unidades.map((u) => [u.caminho, u.ecossistemas.map((e) => e.id).join(','), u.ecossistemas[0]?.comandoDeTeste?.comando ?? null]),
    [
      ['packages/media', 'node', 'npm test'],
      ['packages/soma', 'node', 'npm test'],
      ['servicos/relatorios', 'python', null],
    ],
  );
  assert.ok(inv.monorepo.unidades.every((u) => /executada separadamente por "verificar"/.test(u.execucao)));
});

test('monorepo: só desce até 3 níveis e ignora pastas ignoradas e exemplos', () => {
  const dir = criarProjeto({
    'package.json': PACKAGE_JSON_TESTE,
    'a/b/c/package.json': '{}',
    'a/b/c/d/package.json': '{}',
    'node_modules/x/package.json': '{}',
    'exemplos/y/package.json': '{}',
    'go.work': 'go 1.21\n',
    'pnpm-workspace.yaml': 'packages:\n  - a/*\n',
  });
  const { monorepo } = investigar(dir);
  assert.deepEqual(monorepo.unidades.map((u) => u.caminho), ['a/b/c']);
  assert.deepEqual(monorepo.marcadoresNaRaiz, ['pnpm-workspace.yaml', 'go.work']);
});

test('monorepo com comando único (--comando): as unidades continuam descobertas e o relatório diz que não foram executadas separadamente', () => {
  const r = cliJson(['verificar', ex('monorepo-simples'), '--comando', 'node -e "process.exit(0)"']);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo');
  assert.equal(r.json.unidades, null);
  assert.equal(r.json.modoDeExecucao.tipo, 'comando-unico');
  assert.match(r.json.modoDeExecucao.motivo, /--comando/);
  assert.equal(r.json.execucoes.filter((e) => e.tipo === 'testes').length, 1);
  assert.equal(r.json.ecossistemas.monorepo.unidades.length, 3);
  assert.ok(r.json.naoVerificado.some((i) => /Unidades de monorepo encontradas \(3\): não executadas separadamente \(comando único informado com --comando\)/.test(i)));
  const md = fs.readFileSync(path.join(r.saida, 'relatorio.md'), 'utf8');
  assert.match(md, /### Unidades de monorepo/);
  assert.match(md, /\| `packages\/soma` \| Node\.js \| `npm test` \| não executada separadamente \(comando único na raiz\) \|/);
  assert.doesNotMatch(md, /## Unidades de execução/);
});

test('monorepo sem --comando: cada unidade é executada separadamente e a unidade Python sem testes deixa o projeto inconclusivo', () => {
  const r = cliJson(['verificar', ex('monorepo-simples')]);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo');
  assert.equal(r.json.modoDeExecucao.tipo, 'por-unidade');
  assert.equal(r.json.ecossistemas.monorepo.unidades.length, 3);
  assert.ok(r.json.ecossistemas.monorepo.unidades.every((u) => /executada separadamente|ignorada/.test(u.execucao)));
  assert.ok(!r.json.naoVerificado.some((i) => /não executadas separadamente/.test(i)));
  const porCaminho = Object.fromEntries(r.json.unidades.map((u) => [`${u.caminho}:${u.ecossistema.id}`, u.decisao]));
  assert.deepEqual(porCaminho, {
    '.:node': 'ignorada',
    'packages/media:node': 'aprovado',
    'packages/soma:node': 'aprovado',
    'servicos/relatorios:python': 'inconclusivo',
  });
  assert.ok(r.json.motivos.some((m) => /Unidade servicos\/relatorios \(Python\): Não foi detectado um comando de teste/.test(m)), r.json.motivos.join(' | '));
});

test('Node.js e Python na mesma raiz, com comando único: um comando executado, o outro ecossistema dito como não executado', () => {
  const r = cliJson(['verificar', ex('multi-node-python'), '--comando', 'npm test']);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo');
  assert.ok(
    r.json.motivos.some((m) => /o código de Python não teve testes executados nesta verificação; não há evidência sobre ele.*--comando.*contraprova\.json.*pasta dele/.test(m)),
    r.json.motivos.join(' | '),
  );
  assert.equal(r.json.ecossistemas.reconhecidos.find((x) => x.id === 'python').arquivosDeCodigo, 1);
  assert.deepEqual(r.json.investigacao.ecossistemas, ['node', 'python']);
  assert.equal(r.json.comandoDeTeste.comando, 'npm test');
  assert.equal(r.json.unidades, null);
  assert.equal(r.json.modoDeExecucao.tipo, 'comando-unico');
  const e = r.json.ecossistemas;
  assert.deepEqual(e.executados, ['node']);
  assert.deepEqual(e.naoExecutados, ['python']);
  assert.deepEqual(e.reconhecidos.map((x) => [x.id, x.testesExecutados]), [['node', true], ['python', false]]);
  assert.ok(r.json.prova.mutantes.length > 0);
  assert.ok(r.json.prova.mutantes.every((m) => m.arquivo.endsWith('.js') && m.ecossistema === 'node'), 'nenhum defeito em Python');
  assert.ok(r.json.naoVerificado.some((i) => /Python \(reconhecido\): os testes dele não foram executados/.test(i)));
  assert.match(r.json.escopo.descricao, /Não cobre o código de Python/);
  assert.ok(r.json.avisos.some((a) => /"unidades" do contraprova\.json não foi usado.*comando único informado com --comando/.test(a)), r.json.avisos.join(' | '));
  const md = fs.readFileSync(path.join(r.saida, 'relatorio.md'), 'utf8');
  assert.match(md, /## Ecossistemas/);
  assert.match(md, /Os testes de Python NÃO foram executados/);
  assert.ok(r.json.investigacao.inventario.some((a) => a.arquivo === 'test_util.py'), 'o inventário vê os testes Python');
});

test('Node.js e Python na mesma raiz, sem comando único: cada ecossistema roda a própria suíte, no adaptador dele, e o projeto é aprovado', comPython, () => {
  const r = cliJson(['verificar', ex('multi-node-python')]);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'aprovado');
  assert.equal(r.json.modoDeExecucao.tipo, 'por-unidade');
  assert.deepEqual(r.json.unidades.map((u) => [u.caminho, u.ecossistema.id, u.decisao]), [
    ['.', 'node', 'aprovado'],
    ['.', 'python', 'aprovado'],
  ]);
  const node = r.json.unidades[0];
  const py = r.json.unidades[1];
  assert.equal(node.comandoDeTeste.comando, 'npm test');
  assert.match(py.comandoDeTeste.comando, /python3? -m unittest$/);
  assert.match(py.comandoDeTeste.origem, /contraprova\.json \(unidades\)/);
  assert.ok(node.prova.mutantes.length > 0 && node.prova.mutantes.every((m) => m.arquivo.endsWith('.js') && m.ecossistema === 'node'));
  assert.ok(py.prova.mutantes.length > 0 && py.prova.mutantes.every((m) => m.arquivo === 'util.py' && m.ecossistema === 'python'));
  assert.deepEqual(r.json.execucoes.filter((e) => e.tipo === 'testes').map((e) => [e.unidade, e.ecossistema]), [['.', 'node'], ['.', 'python']]);
});

test('Node.js com só um arquivo de teste Python solto (sem código Python): aprovado, porque não há código Python sem evidência', () => {
  const dir = criarProjeto({
    'package.json': PACKAGE_JSON_TESTE,
    'src/soma.js': 'export function soma(a, b) {\n  return a + b;\n}\n',
    'test/soma.test.js':
      "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { soma } from '../src/soma.js';\n\ntest('soma', () => {\n  assert.equal(soma(2, 3), 5);\n});\n",
    'test_solto.py': 'def test_a():\n    assert 1 == 1\n',
  });
  const r = cliJson(['verificar', dir]);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.deepEqual(r.json.ecossistemas.naoExecutados, ['python']);
  assert.equal(r.json.ecossistemas.reconhecidos.find((x) => x.id === 'python').arquivosDeCodigo, 0);
});

test('Node.js e Python: com --comando, o primeiro ecossistema reconhecido é o que fica como executado', () => {
  const r = cliJson(['verificar', ex('multi-node-python'), '--comando', 'node --test', '--sem-prova']);
  assert.deepEqual(r.json.ecossistemas.executados, ['node']);
  assert.deepEqual(r.json.ecossistemas.naoExecutados, ['python']);
});

test('ecossistema sem adaptador (Rust) e sem --comando: inconclusivo, dizendo que foi reconhecido pelo nome', () => {
  const r = cliJson(['verificar', ex('rust-desconhecido')]);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo');
  assert.deepEqual(r.json.investigacao.ecossistemas, []);
  assert.deepEqual(r.json.investigacao.reconhecidosPeloNome.map((x) => x.id), ['rust']);
  assert.ok(r.json.motivos.some((m) => /Rust, pelo arquivo Cargo\.toml.*sem adaptador especializado.*nenhum --comando/.test(m)));
  assert.equal(r.json.execucoes.length, 0);
});

test('ecossistema sem adaptador (Rust) com --comando que passa: inconclusivo por falta de medição, nunca aprovado', () => {
  const r = cliJson(['verificar', ex('rust-desconhecido'), '--comando', 'node -e "process.exit(0)"']);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo');
  assert.equal(r.json.execucoes.filter((e) => e.tipo === 'testes').length, 1);
  assert.equal(r.json.prova.executada, false);
  assert.equal(r.json.prova.mutantes.length, 0);
  assert.ok(r.json.motivos.some((m) => /não há adaptador para este ecossistema: os testes rodaram \(código de saída 0\), mas a eficácia deles não pode ser medida.*falta de medição, não falta de qualidade/.test(m)));
  assert.equal(r.json.ecossistemas.genericoUsado, true);
  assert.match(r.json.escopo.descricao, /adaptador genérico/);
  assert.ok(r.json.naoVerificado.some((i) => /Ecossistema sem adaptador especializado: só o código de saída/.test(i)));
  const md = fs.readFileSync(path.join(r.saida, 'relatorio.md'), 'utf8');
  assert.match(md, /Rust, pelo arquivo `Cargo\.toml`: reconhecido pelo nome, sem adaptador especializado/);
  assert.match(md, /executado pelo adaptador genérico/);
});

test('ecossistema sem adaptador (Rust): testes que falham continuam bloqueando', () => {
  const r = cliJson(['verificar', ex('rust-desconhecido'), '--comando', 'node -e "process.exit(3)"']);
  assert.equal(r.codigo, 1, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'bloqueado');
});

test('o comando provar também diz que a prova não pode rodar sem adaptador', () => {
  const r = cliJson(['provar', ex('rust-desconhecido'), '--comando', 'node -e "process.exit(0)"']);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.ok(r.json.avisos.some((a) => /não há adaptador para este ecossistema/.test(a)));
});

test('o iniciar cita o ecossistema reconhecido só pelo nome', () => {
  const dir = criarProjeto({ 'Cargo.toml': '[package]\nname = "x"\n' });
  const r = cliJson(['iniciar', dir]);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.deepEqual(r.json.investigacao.reconhecidosPeloNome.map((x) => x.nome), ['Rust']);
});

// Go de ponta a ponta

test('exemplo go-correto: aprovado, código 0, todos os defeitos válidos detectados', comGo, () => {
  const r = cliJson(['verificar', ex('go-correto')]);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'aprovado');
  assert.deepEqual(r.json.investigacao.ecossistemas, ['go']);
  assert.equal(r.json.comandoDeTeste.comando, 'go test -v ./...');
  assert.equal(r.json.execucaoDosTestes.testesExecutados, 5);
  assert.ok(r.json.prova.resumo.validos >= 5);
  assert.equal(r.json.prova.resumo.detectados, r.json.prova.resumo.validos);
  assert.ok(r.json.prova.mutantes.every((m) => m.arquivo === 'calc.go' && m.ecossistema === 'go'));
});

test('exemplo go-teste-fraco: inconclusivo, código 2, com defeitos sobreviventes', comGo, () => {
  const r = cliJson(['verificar', ex('go-teste-fraco')]);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo');
  assert.ok(r.json.prova.resumo.naoDetectados >= 1);
  assert.ok(r.json.prova.resumo.detectados >= 1);
  assert.ok(r.json.motivos.some((m) => /sobreviveram/.test(m)));
});

test('Go: defeito que não compila (erro de tipo) é inválido, não detectado', comGo, () => {
  const dir = criarProjeto({
    'go.mod': 'module exemplo/junta\n\ngo 1.21\n',
    'junta.go': 'package junta\n\nfunc Junta(a, b string) string {\n\treturn a + b\n}\n',
    'junta_test.go': 'package junta\n\nimport "testing"\n\nfunc TestJunta(t *testing.T) {\n\tif Junta("a", "b") != "ab" {\n\t\tt.Error("errado")\n\t}\n}\n',
  });
  const r = cliJson(['verificar', dir]);
  assert.notEqual(r.json, null, r.stdout + r.stderr);
  const [m] = r.json.prova.mutantes;
  assert.equal(m.resultado, 'inválido');
  assert.match(m.motivoInvalido, /build failed|invalid operation|undefined|cannot use/);
  assert.equal(r.json.decisao, 'inconclusivo');
});

test('Go: um teste que falha bloqueia', comGo, () => {
  const dir = criarProjeto({
    'go.mod': 'module exemplo/falha\n\ngo 1.21\n',
    'a.go': 'package falha\n\nfunc Um() int { return 2 }\n',
    'a_test.go': 'package falha\n\nimport "testing"\n\nfunc TestUm(t *testing.T) {\n\tif Um() != 1 {\n\t\tt.Fatal("não é 1")\n\t}\n}\n',
  });
  const r = cliJson(['verificar', dir]);
  assert.equal(r.codigo, 1, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'bloqueado');
});

test('Go: módulo ausente é falha de ambiente, não de comportamento', comGo, () => {
  const dir = criarProjeto({ 'a.go': 'package a\n\nfunc A() {}\n', 'a_test.go': 'package a\n\nimport "testing"\n\nfunc TestA(t *testing.T) { A() }\n' });
  const r = cliJson(['verificar', dir]);
  assert.equal(r.codigo, 2, r.stdout + r.stderr);
  assert.equal(r.json.decisao, 'inconclusivo');
  assert.ok(r.json.motivos.some((m) => /falha de ambiente/.test(m)), r.json.motivos.join('\n'));
});

// Validação de sintaxe dentro da prova

test('defeito que quebra a sintaxe é inválido sem rodar a suíte (validação barata do adaptador)', () => {
  const dir = criarProjeto({
    'package.json': PACKAGE_JSON_TESTE,
    // Na classe do modo v, && é interseção; trocado por || vira um erro de sintaxe da expressão regular.
    'src/classe.js': 'export const SO_MINUSCULA = /^[\\w&&[a-z]]+$/v;\n\nexport function ehMinuscula(texto) {\n  return SO_MINUSCULA.test(texto);\n}\n',
    'test/classe.test.js':
      "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { ehMinuscula } from '../src/classe.js';\n\ntest('ehMinuscula', () => {\n  assert.equal(ehMinuscula('abc'), true);\n  assert.equal(ehMinuscula('aBc'), false);\n});\n",
  });
  const r = cliJson(['verificar', dir]);
  assert.notEqual(r.json, null, r.stdout + r.stderr);
  const m = r.json.prova.mutantes.find((x) => x.linha === 1);
  assert.equal(m.resultado, 'inválido');
  assert.equal(m.validadoPorSintaxe, true);
  assert.equal(m.execucao, null, 'a suíte não rodou para este defeito');
  assert.match(m.motivoInvalido, /SyntaxError/);
});
