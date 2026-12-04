// Pacote do npm: o tarball gerado por "npm pack" tem o que deve ter (motor e skill), não tem o que não deve
// (testes, exemplos, documentação interna, .github) e funciona instalado numa pasta limpa, sem rede.
// Não publica nada: "npm pack" só gera o arquivo, e o pacote só é publicado pelo mantenedor, com a conta dele.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// No Windows o npm é um .cmd e só abre com shell, e aí os argumentos são concatenados numa linha de comando:
// os que têm caracteres fora do básico vão entre aspas. Nos demais sistemas não há shell e os argumentos vão
// literais, sem aspas.
const SHELL = process.platform === 'win32';

function npm(args, cwd) {
  const finais = SHELL ? args.map((a) => (/^[\w.@:=\/-]+$/.test(a) ? a : `"${a}"`)) : args;
  return spawnSync('npm', finais, { cwd, encoding: 'utf8', shell: SHELL, timeout: 120000 });
}

const versaoDoNpm = npm(['--version'], RAIZ);
const SEM_NPM = versaoDoNpm.status !== 0 ? 'npm não está disponível' : false;

test('npm pack: o pacote leva o motor e a skill e não leva testes nem exemplos', { skip: SEM_NPM }, () => {
  const r = npm(['pack', '--dry-run', '--json', '--ignore-scripts'], RAIZ);
  assert.equal(r.status, 0, r.stderr);
  const info = JSON.parse(r.stdout)[0];
  const arquivos = info.files.map((f) => f.path.replace(/\\/g, '/'));
  assert.ok(arquivos.includes('package.json'));
  assert.ok(arquivos.includes('LICENSE'));
  assert.ok(arquivos.includes('motor/bin/contraprova.js'));
  assert.ok(arquivos.includes('motor/src/cli.js'));
  assert.ok(arquivos.includes('skills/contraprova/SKILL.md'));
  const indevidos = arquivos.filter((a) => /^(motor\/(testes|exemplos)|\.github|\.claude|docs|site|deploy|scripts)\//.test(a) || /^(AGENTS|CLAUDE|PROGRESS)\.md$/.test(a));
  assert.deepEqual(indevidos, []);
  assert.ok(info.size < 1024 * 1024, `tarball inesperadamente grande: ${info.size} bytes`);
});

test('o tarball instalado numa pasta limpa, offline, roda --versao e verificar', { skip: SEM_NPM, timeout: 240000 }, () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'contraprova-pacote-'));
  try {
    const dest = path.join(tmp, 'tgz');
    fs.mkdirSync(dest);
    const p = npm(['pack', '--ignore-scripts', '--pack-destination', dest], RAIZ);
    assert.equal(p.status, 0, p.stderr);
    const tgz = path.join(dest, fs.readdirSync(dest).find((n) => n.endsWith('.tgz')));
    const uso = path.join(tmp, 'uso');
    fs.mkdirSync(uso);
    fs.writeFileSync(path.join(uso, 'package.json'), '{"name":"uso","version":"1.0.0","private":true}\n');
    const i = npm(['install', tgz, '--offline', '--no-audit', '--no-fund', '--ignore-scripts'], uso);
    assert.equal(i.status, 0, i.stderr);
    const v = npm(['exec', '--no-install', '--', 'contraprova', '--versao'], uso);
    assert.equal(v.status, 0, v.stderr);
    const esperada = JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8')).version;
    assert.equal(v.stdout.trim(), esperada);

    // O exemplo correto, copiado para fora do repositório, precisa dar aprovado com o motor instalado.
    const exemplo = path.join(tmp, 'correto');
    fs.cpSync(path.join(RAIZ, 'motor', 'exemplos', 'correto'), exemplo, { recursive: true });
    const bin = path.join(uso, 'node_modules', 'contraprova', 'motor', 'bin', 'contraprova.js');
    const r = spawnSync(process.execPath, [bin, 'verificar', exemplo, '--sem-historico'], { encoding: 'utf8', timeout: 200000 });
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    assert.match(r.stdout, /APROVADO/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('package.json está pronto para publicar: sem dependências, versão do CHANGELOG, files e bin corretos', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8'));
  assert.equal(pkg.private, undefined, 'o private sai na 0.1.0; publicar continua sendo passo do mantenedor');
  assert.equal(pkg.name, 'contraprova');
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  assert.equal(pkg.license, 'MIT');
  assert.equal(pkg.engines.node, '>=22');
  assert.deepEqual(pkg.bin, { contraprova: 'motor/bin/contraprova.js' });
  assert.ok(fs.existsSync(path.join(RAIZ, pkg.bin.contraprova)), 'o arquivo do bin precisa existir');
  assert.match(pkg.repository.url, /Efer-Eder\/contraprova/);
  assert.match(pkg.bugs.url, /Efer-Eder\/contraprova/);
  assert.ok(pkg.homepage);
  assert.ok(pkg.keywords.length > 0);
  for (const campo of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies', 'bundledDependencies', 'bundleDependencies']) {
    assert.equal(pkg[campo], undefined, `o pacote não pode ter ${campo}`);
  }
  assert.deepEqual(pkg.files, ['motor/bin', 'motor/src', 'skills']);
  for (const f of pkg.files) {
    assert.doesNotMatch(f, /testes|exemplos|docs|site|deploy|scripts|\.github|\.claude/, `files não pode levar ${f}`);
  }
});

test('a versão do package.json é a do CHANGELOG mais recente e a CLI mostra a mesma', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8'));
  const changelog = fs.readFileSync(path.join(RAIZ, 'CHANGELOG.md'), 'utf8');
  const versoes = [...changelog.matchAll(/^## \[(\d+\.\d+\.\d+)\] - \d{4}-\d{2}-\d{2}$/gm)].map((m) => m[1]);
  assert.ok(versoes.length > 0, 'o CHANGELOG precisa ter ao menos uma versão lançada');
  assert.equal(pkg.version, versoes[0], 'versão do package.json diverge da mais recente do CHANGELOG');
  const r = spawnSync(process.execPath, [path.join(RAIZ, 'motor', 'bin', 'contraprova.js'), '--versao'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), pkg.version);
});
