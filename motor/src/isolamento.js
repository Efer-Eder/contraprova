// Isolamento da execução do código do projeto. Dois modos:
// - "nenhum" (padrão): o código roda na máquina, com as permissões de quem chamou o motor. Não é isolamento.
// - "conteiner": cada execução (testes, prova, sentinela, base final, unidades) roda dentro de um contêiner
//   Docker ou Podman, sobre uma cópia temporária do projeto, sem rede, sem a pasta original e sem o ambiente
//   do usuário. Contêiner NÃO é máquina virtual: o kernel é compartilhado com a máquina.
// O motor nunca baixa imagem e nunca cai para "sem isolamento" quando o contêiner não está disponível.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DIRS_IGNORADOS, ehArquivoDeAmbiente } from './util.js';

export const MODOS_DE_ISOLAMENTO = ['nenhum', 'conteiner'];
export const MOTORES_DE_CONTEINER = ['docker', 'podman'];
export const PADRAO_DE_ISOLAMENTO = 'nenhum';

/** Ponto de montagem da cópia dentro do contêiner. */
const DESTINO_DA_COPIA = '/work';

/** Limites de recursos de cada execução. Estourar a memória encerra o processo (código 137) e vira inconclusivo. */
export const LIMITES_DO_CONTEINER = { memoria: '2g', cpus: '2', processos: 1024, tmp: '1g' };

/** Argumentos fixos do "run" (os que dependem da execução, como nome, usuário, pasta e variáveis, ficam de fora). */
export const ARGUMENTOS_FIXOS_DO_CONTEINER = [
  '--rm',
  '--init',
  '--pull=never',
  '--network=none',
  '--cap-drop=ALL',
  '--security-opt=no-new-privileges',
  '--read-only',
  `--tmpfs=/tmp:rw,exec,nosuid,nodev,size=${LIMITES_DO_CONTEINER.tmp}`,
  `--memory=${LIMITES_DO_CONTEINER.memoria}`,
  `--memory-swap=${LIMITES_DO_CONTEINER.memoria}`,
  `--cpus=${LIMITES_DO_CONTEINER.cpus}`,
  `--pids-limit=${LIMITES_DO_CONTEINER.processos}`,
];

/** Variáveis fixadas dentro do contêiner: o HOME e as pastas de cache vão para o /tmp (o resto do disco é somente leitura). */
const VARIAVEIS_FIXAS = { HOME: '/tmp', TMPDIR: '/tmp', GOCACHE: '/tmp/go-cache', GOPATH: '/tmp/go', GOTOOLCHAIN: 'local', GOFLAGS: '-buildvcs=false' };

/** Variáveis que descrevem a máquina do usuário e não fazem sentido (ou vazariam caminhos) dentro do contêiner. */
const SO_DO_ANFITRIAO = new Set([
  'PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'SYSTEMDRIVE', 'OS',
  'TEMP', 'TMP', 'TMPDIR', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'HOMEDRIVE', 'HOMEPATH',
  'PROGRAMDATA', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'PROGRAMW6432', 'COMMONPROGRAMFILES',
  'COMMONPROGRAMFILES(X86)', 'COMMONPROGRAMW6432', 'ALLUSERSPROFILE', 'PUBLIC',
  'PROCESSOR_ARCHITECTURE', 'NUMBER_OF_PROCESSORS', 'SHELL', 'VIRTUAL_ENV', 'CONDA_PREFIX',
  'GOPATH', 'GOROOT', 'GOCACHE', 'GOMODCACHE', 'PWD', 'OLDPWD',
]);

const NOME_VALIDO = /^[A-Za-z_][A-Za-z0-9_]*$/;
const REFERENCIA_VALIDA = /^[A-Za-z0-9][A-Za-z0-9._\/:@-]*$/;

/** A referência de imagem tem de ser um nome (nunca algo que o motor leia como opção). */
export function referenciaDeImagemValida(texto) {
  return typeof texto === 'string' && texto.length <= 300 && REFERENCIA_VALIDA.test(texto);
}

/** Variáveis do próprio processo que o cliente do Docker ou do Podman precisa para achar o motor. Nunca entram no contêiner. */
const DO_CLIENTE = [
  'PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'PROGRAMDATA',
  'PROGRAMFILES', 'TEMP', 'TMP', 'TMPDIR', 'USER', 'USERNAME', 'LOGNAME', 'XDG_RUNTIME_DIR', 'XDG_CONFIG_HOME', 'DBUS_SESSION_BUS_ADDRESS',
  'DOCKER_HOST', 'DOCKER_CONTEXT', 'DOCKER_CONFIG', 'DOCKER_CERT_PATH', 'DOCKER_TLS_VERIFY', 'CONTAINER_HOST', 'CONTAINER_CONNECTION',
];

function ambienteDoCliente() {
  const env = {};
  const maiusculas = new Set(DO_CLIENTE);
  for (const [nome, valor] of Object.entries(process.env)) if (maiusculas.has(nome.toUpperCase())) env[nome] = valor;
  return env;
}

/** Das variáveis já filtradas pelo motor, as que vão para dentro do contêiner (só nomes válidos e que não são da máquina). */
export function variaveisParaOConteiner(envFiltrado) {
  const passadas = {};
  for (const [nome, valor] of Object.entries(envFiltrado)) {
    const n = nome.toUpperCase();
    if (!NOME_VALIDO.test(nome) || SO_DO_ANFITRIAO.has(n) || n.startsWith('DOCKER_') || n.startsWith('CONTAINER_')) continue;
    if (Object.hasOwn(VARIAVEIS_FIXAS, nome)) continue;
    passadas[nome] = valor;
  }
  return passadas;
}

function usuarioDoConteiner() {
  if (process.platform !== 'win32' && typeof process.getuid === 'function' && process.getuid() !== 0) {
    return { id: `${process.getuid()}:${process.getgid()}`, root: false };
  }
  if (process.platform === 'win32') return { id: '1000:1000', root: false };
  // Quem chama é root: sem remapeamento de usuário não dá para escrever na cópia como outro usuário.
  return { id: '0:0', root: true };
}

const primeiraLinha = (t) => String(t ?? '').split('\n').map((l) => l.trim()).find(Boolean) ?? '';
const trecho = (t, n = 300) => {
  const s = String(t ?? '').trim().replace(/\s+/g, ' ');
  return s.length > n ? `${s.slice(0, n)}...` : s;
};

/**
 * Acha o motor de contêiner: o primeiro, na ordem docker e podman, que existe no PATH (ou o pedido com
 * --motor-de-conteiner). Se o encontrado não responde, o resultado é indisponível: não tenta outro nem segue sem isolamento.
 */
export function detectarMotor(preferido = null, rodar = spawnSync) {
  const candidatos = preferido ? [preferido] : MOTORES_DE_CONTEINER;
  const opcoes = { encoding: 'utf8', windowsHide: true, env: ambienteDoCliente(), timeout: 20000 };
  for (const nome of candidatos) {
    const v = rodar(nome, ['--version'], opcoes);
    if (v.error || v.status !== 0) continue;
    const versao = primeiraLinha(v.stdout) || primeiraLinha(v.stderr) || 'versão desconhecida';
    const info = rodar(nome, ['info'], { ...opcoes, timeout: 60000 });
    if (info.error || info.status !== 0) {
      return {
        ok: false,
        motivo:
          `O ${nome} foi encontrado (${versao}), mas não respondeu: ${trecho(info.error?.message ?? info.stderr ?? info.stdout) || 'sem mensagem'}. ` +
          `Inicie o ${nome} (no Windows e no macOS, abra o Docker Desktop e espere ele ficar pronto) e rode de novo. O motor não executa sem o isolamento pedido.`,
      };
    }
    return { ok: true, nome, versao };
  }
  return {
    ok: false,
    motivo: preferido
      ? `O motor de contêiner "${preferido}" não foi encontrado no PATH. Instale-o ou escolha outro com --motor-de-conteiner. O motor não executa sem o isolamento pedido.`
      : 'Nenhum motor de contêiner (docker ou podman) foi encontrado no PATH. Instale um deles para usar --isolamento conteiner. O motor não executa sem o isolamento pedido; --isolamento nenhum roda sem proteção nenhuma.',
  };
}

/** A imagem existe localmente? Nunca baixa. Devolve o id (com o qual a execução é feita) e os digests. */
export function inspecionarImagem(motor, referencia, rodar = spawnSync) {
  const r = rodar(motor.nome, ['image', 'inspect', referencia], { encoding: 'utf8', windowsHide: true, env: ambienteDoCliente(), timeout: 60000, maxBuffer: 20 * 1024 * 1024 });
  if (r.error || r.status !== 0) {
    return {
      ok: false,
      motivo:
        `A imagem "${referencia}" não existe localmente (ou o ${motor.nome} não conseguiu inspecioná-la) e o motor nunca baixa imagem sozinho. ` +
        `Baixe você mesmo, depois de conferir a origem: ${motor.nome} pull ${referencia}`,
    };
  }
  let dados;
  try {
    dados = JSON.parse(r.stdout)[0];
  } catch {
    dados = null;
  }
  if (!dados?.Id) return { ok: false, motivo: `A resposta do ${motor.nome} sobre a imagem "${referencia}" não pôde ser lida: não dá para fixar a imagem usada.` };
  const id = String(dados.Id).replace(/^sha256:/, '');
  return {
    ok: true,
    referencia,
    id,
    idCompleto: String(dados.Id).startsWith('sha256:') ? String(dados.Id) : `sha256:${dados.Id}`,
    repoDigests: Array.isArray(dados.RepoDigests) ? dados.RepoDigests : [],
    sistema: dados.Os ?? null,
    arquitetura: dados.Architecture ?? null,
    fixadaPorDigest: /@sha256:[0-9a-f]{64}$/.test(referencia),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Cópia do projeto para o contêiner

const PASTAS_DE_DEPENDENCIAS_COPIADAS = new Set(['node_modules', 'vendor']);

/**
 * Copia o projeto para a pasta temporária que será montada no contêiner. Mesma filtragem da prova (sem .git,
 * .env, pastas de build e links simbólicos), com uma diferença: node_modules e vendor entram, porque sem
 * rede o contêiner não consegue instalar nada. Ambientes virtuais do Python (.venv, venv) NÃO entram: eles
 * guardam caminhos e binários da máquina de origem e não funcionam em outro sistema. Dentro de node_modules,
 * links simbólicos relativos que ficam dentro da cópia (os de .bin no Linux e no macOS) são preservados.
 */
export function copiarParaConteiner(origem, destino) {
  const omitidosDeAmbiente = [];
  const dependenciasCopiadas = new Set();
  let linksOmitidos = 0;
  let linksPreservados = 0;
  const raizDestino = path.resolve(destino);

  const visitar = (relDir, dentroDeDependencias) => {
    const absOrigem = path.join(origem, ...relDir.split('/').filter(Boolean));
    const absDestino = path.join(destino, ...relDir.split('/').filter(Boolean));
    fs.mkdirSync(absDestino, { recursive: true });
    for (const e of fs.readdirSync(absOrigem, { withFileTypes: true })) {
      const rel = relDir ? `${relDir}/${e.name}` : e.name;
      const de = path.join(absOrigem, e.name);
      const para = path.join(absDestino, e.name);
      if (e.isSymbolicLink()) {
        if (dentroDeDependencias && preservarLink(de, para, raizDestino)) linksPreservados += 1;
        else linksOmitidos += 1;
        continue;
      }
      if (e.isDirectory()) {
        if (dentroDeDependencias) {
          visitar(rel, true);
        } else if (PASTAS_DE_DEPENDENCIAS_COPIADAS.has(e.name)) {
          dependenciasCopiadas.add(rel);
          visitar(rel, true);
        } else if (!DIRS_IGNORADOS.has(e.name)) {
          visitar(rel, false);
        }
      } else if (e.isFile()) {
        if (!dentroDeDependencias && ehArquivoDeAmbiente(e.name)) omitidosDeAmbiente.push(rel);
        else fs.copyFileSync(de, para);
      }
    }
  };
  visitar('', false);
  return { omitidosDeAmbiente: omitidosDeAmbiente.sort(), linksOmitidos, linksPreservados, dependenciasCopiadas: [...dependenciasCopiadas].sort() };
}

function preservarLink(de, para, raizDestino) {
  try {
    const alvo = fs.readlinkSync(de);
    if (path.isAbsolute(alvo)) return false;
    const resolvido = path.resolve(path.dirname(para), alvo);
    if (resolvido !== raizDestino && !resolvido.startsWith(raizDestino + path.sep)) return false;
    const ehPasta = fs.statSync(de).isDirectory();
    fs.symlinkSync(alvo, para, ehPasta ? 'dir' : 'file');
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Execução dentro do contêiner

const ativos = new Map();
let ganchoInstalado = false;

function removerAtivos() {
  for (const [nome, motor] of ativos) removerConteiner(motor, nome);
  ativos.clear();
}

function removerConteiner(motor, nome) {
  try {
    spawnSync(motor, ['rm', '-f', nome], { windowsHide: true, stdio: 'ignore', env: ambienteDoCliente(), timeout: 30000 });
  } catch {
    // melhor esforço
  }
}

/**
 * Plano de uma execução no contêiner: programa, argumentos e ambiente do processo cliente, mais como encerrar
 * e como interpretar os códigos de saída do próprio motor.
 * @param {{motor: string, imagemId: string, raiz: string}} iso raiz é a cópia montada em /work.
 */
export function planoDoConteiner(iso, comando, cwd, envFiltrado, { stdin = false } = {}) {
  const rel = path.relative(iso.raiz, cwd).split(path.sep).filter(Boolean);
  if (rel.includes('..') || path.isAbsolute(path.relative(iso.raiz, cwd))) throw new Error('A pasta de execução está fora da cópia isolada.');
  if (iso.raiz.includes(',')) throw new Error('O caminho da cópia temporária tem vírgula e não pode ser montado no contêiner.');
  const nome = `contraprova-${process.pid}-${randomBytes(4).toString('hex')}`;
  const passadas = variaveisParaOConteiner(envFiltrado);
  const usuario = usuarioDoConteiner();
  const args = [
    'run', ...(stdin ? ['-i'] : []), '--name', nome, ...ARGUMENTOS_FIXOS_DO_CONTEINER,
    '--user', usuario.id,
    '--mount', `type=bind,source=${iso.raiz},target=${DESTINO_DA_COPIA}`,
    '--workdir', [DESTINO_DA_COPIA, ...rel].join('/'),
  ];
  for (const [k, v] of Object.entries(VARIAVEIS_FIXAS)) args.push('-e', `${k}=${v}`);
  // Sem valor na linha de comando: o cliente lê o valor do próprio ambiente, e ele não aparece na lista de processos.
  for (const k of Object.keys(passadas)) args.push('-e', k);
  args.push('--entrypoint', 'sh', iso.imagemId, '-c', comando);
  if (!ganchoInstalado) {
    ganchoInstalado = true;
    process.on('exit', removerAtivos);
  }
  ativos.set(nome, iso.motor);
  return {
    programa: iso.motor,
    args,
    env: { ...ambienteDoCliente(), ...passadas },
    nome,
    encerrar: () => removerConteiner(iso.motor, nome),
    concluido: () => ativos.delete(nome),
    /** O código 125 é do próprio motor (não conseguiu criar o contêiner); 137 é SIGKILL (por exemplo, limite de memória). */
    interpretar(r) {
      const saida = trecho(r.saida);
      if (r.codigo === 125) {
        return `o ${iso.motor} não conseguiu iniciar o contêiner (código 125): ${saida || 'sem mensagem'}`;
      }
      if (r.codigo === 137) {
        return `o processo foi encerrado à força dentro do contêiner (código 137), em geral pelo limite de memória (${LIMITES_DO_CONTEINER.memoria}): não é falha de comportamento dos testes`;
      }
      return null;
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Contexto de isolamento de uma rodada do motor

const TABELA_NENHUM = [
  { item: 'Arquivos da máquina fora do projeto (home, chaves, outros projetos)', protegido: 'não', como: 'o código roda com as permissões de quem chamou o motor e lê e grava onde essa pessoa lê e grava', medicao: 'medido pela sonda (a sonda leu o arquivo canário fora da pasta do projeto)' },
  { item: 'O projeto original', protegido: 'não', como: 'a execução principal dos testes roda na pasta original e pode alterá-la ou apagá-la; só a prova usa cópia', medicao: 'medido pela sonda (a sonda gravou um arquivo na pasta original)' },
  { item: 'Credenciais em variáveis de ambiente', protegido: 'parcial', como: 'o ambiente é filtrado (só uma lista permitida e o que o contraprova.json declara); vale também no contêiner', medicao: 'medido pela sonda (a variável secreta não declarada não chegou; com --herdar-ambiente chegou)' },
  { item: 'Credenciais guardadas em arquivos (~/.ssh, ~/.aws, tokens salvos)', protegido: 'não', como: 'ficam legíveis para o código', medicao: 'medido pela sonda (mesmo mecanismo do arquivo canário)' },
  { item: 'Rede (internet e serviços em localhost)', protegido: 'não', como: 'o código tem a mesma rede da máquina', medicao: 'medido pela sonda (a sonda conectou a um servidor da máquina)' },
  { item: 'Bancos e serviços locais (Postgres, Redis, socket do Docker)', protegido: 'não', como: 'acessíveis como para qualquer programa do usuário', medicao: 'medido só pelo caso da conexão da sonda ao servidor da máquina; os serviços em si não foram sondados' },
  { item: 'Processos da máquina', protegido: 'não', como: 'o código enxerga e pode encerrar processos do mesmo usuário', medicao: 'não medido por teste' },
  { item: 'Consumo de CPU, memória e disco', protegido: 'não', como: 'só o tempo limite de cada execução vale', medicao: 'não medido por teste' },
  { item: 'Kernel', protegido: 'não se aplica', como: 'não há camada entre o código e o sistema', medicao: 'não medido por teste' },
];

const TABELA_CONTEINER = [
  { item: 'Arquivos da máquina fora do projeto (home, chaves, outros projetos)', protegido: 'sim', como: 'só a cópia temporária do projeto é montada; o contêiner tem o próprio sistema de arquivos, somente leitura, com /tmp em memória', medicao: 'medido pela sonda (o arquivo canário fora da cópia não foi lido)' },
  { item: 'O projeto original', protegido: 'sim', como: 'nenhuma execução roda na pasta original: tudo roda na cópia, que é descartada', medicao: 'medido pela sonda (o arquivo gravado pela sonda ficou só na cópia)' },
  { item: 'Credenciais em variáveis de ambiente', protegido: 'sim', como: 'o ambiente filtrado do motor, sem as variáveis que descrevem a máquina (PATH, HOME, pastas temporárias)', medicao: 'medido pela sonda (a variável secreta não declarada não chegou). Com --herdar-ambiente as variáveis herdadas entram no contêiner' },
  { item: 'Credenciais guardadas em arquivos do próprio projeto (chaves, certificados, tokens fora de .env)', protegido: 'não', como: 'esses arquivos vão para a cópia e o código os lê; sem rede eles não saem pela rede, mas aparecem na saída gravada se o teste os imprimir', medicao: 'não medido por teste' },
  { item: 'Rede (internet e serviços em localhost)', protegido: 'sim', como: '--network=none: o contêiner só tem a própria interface de loopback', medicao: 'medido pela sonda (um contêiner com a rede padrão alcançou o servidor da máquina pelo endereço de rede; com --network=none a conexão falhou). A internet em si não foi sondada' },
  { item: 'Bancos e serviços locais (Postgres, Redis, socket do Docker)', protegido: 'sim', como: 'inalcançáveis com a rede desligada, e o socket do Docker não é montado. A suíte que precisa deles falha dentro do contêiner e pode aparecer como bloqueada: use --isolamento nenhum ou leve o serviço para dentro da imagem', medicao: 'medido só pelo caso da conexão da sonda ao servidor da máquina; os serviços em si não foram sondados' },
  { item: 'Processos da máquina', protegido: 'sim', como: 'o contêiner tem espaço de processos próprio', medicao: 'não medido por teste' },
  { item: 'Consumo de CPU, memória e processos', protegido: 'parcial', como: `limites por execução: ${LIMITES_DO_CONTEINER.memoria} de memória (sem swap), ${LIMITES_DO_CONTEINER.cpus} CPUs, ${LIMITES_DO_CONTEINER.processos} processos, /tmp de ${LIMITES_DO_CONTEINER.tmp}; passar do limite de memória encerra o processo e a execução vira inconclusiva`, medicao: 'não medido por teste' },
  { item: 'Kernel da máquina (fuga do contêiner)', protegido: 'não', como: 'o kernel é compartilhado: contêiner não é máquina virtual, e uma falha do kernel ou do motor de contêiner pode permitir escapar. Capacidades removidas e no-new-privileges reduzem a superfície, não a eliminam', medicao: 'não medido por teste (não dá para medir)' },
  { item: 'O que roda fora do contêiner', protegido: 'não', como: 'a leitura do projeto e a validação de sintaxe dos defeitos (node --check, gofmt, compilação sem execução do Python) rodam na máquina, sobre a cópia, sem executar o código do projeto', medicao: 'não medido por teste' },
];

export const LIMITES_DA_PROTECAO = [
  'Contêiner não é máquina virtual: o kernel é compartilhado com a máquina.',
  'Sem rede, "npm install" e "pip install" não funcionam dentro: as dependências precisam estar na cópia (node_modules é copiado; .venv e venv não, porque não valem em outro sistema) ou numa imagem preparada por quem usa.',
  'Suíte que falha por falta de dependência dentro do contêiner é falha de ambiente: o resultado é inconclusivo, não bloqueado.',
  'Suíte que precisa de rede, banco ou outro serviço falha dentro do contêiner e pode aparecer como bloqueada.',
];

/**
 * Cria o contexto de isolamento de uma rodada. Com o modo "nenhum" ele só descreve (e diz que não protege).
 * Com "conteiner" ele acha o motor e resolve as imagens; se algo não está disponível, devolve o motivo e
 * quem executa transforma isso em inconclusivo.
 */
export function criarContextoDeIsolamento({ modo = PADRAO_DE_ISOLAMENTO, motorPreferido = null, imagemInformada = null, origemDoModo = 'padrão do motor', herdarAmbiente = false } = {}, io = { detectarMotor, inspecionarImagem }) {
  if (modo === 'nenhum') {
    return {
      modo,
      ativo: false,
      descrever: () => ({
        modo,
        origemDoModo,
        isolamento: false,
        aviso: 'Nenhum isolamento: o código analisado roda na máquina, com as permissões de quem chamou o motor.',
        tabela: TABELA_NENHUM,
        como: 'Para isolar, use --isolamento conteiner (o relatório então lista motor, imagem e flags usados).',
      }),
    };
  }
  const motor = io.detectarMotor(motorPreferido);
  const imagens = new Map();
  const usos = new Map();
  const copias = { omitidosDeAmbiente: new Set(), linksOmitidos: 0, linksPreservados: 0, dependenciasCopiadas: new Set(), quantidade: 0 };
  const usuario = usuarioDoConteiner();
  const contexto = {
    modo,
    ativo: true,
    motor,
    indisponivel: motor.ok ? null : motor.motivo,
    /** Resolve a imagem do adaptador (ou a informada). Nunca baixa nada. */
    resolver(adaptador, rotulo = null) {
      if (!motor.ok) return { ok: false, motivo: motor.motivo };
      const referencia = imagemInformada ?? adaptador?.imagemDeConteiner ?? null;
      if (!referencia) {
        return {
          ok: false,
          motivo: `Não há imagem de contêiner para ${adaptador?.nome ?? 'este ecossistema'}: o motor só traz imagem padrão para os ecossistemas com adaptador. Informe uma com --imagem (ou "imagemDeConteiner" no contraprova.json), já baixada com "${motor.nome} pull".`,
        };
      }
      if (!imagens.has(referencia)) imagens.set(referencia, io.inspecionarImagem(motor, referencia));
      const img = imagens.get(referencia);
      if (!img.ok) return { ok: false, motivo: img.motivo };
      const quem = rotulo ?? adaptador?.nome ?? 'projeto';
      if (!usos.has(referencia)) usos.set(referencia, new Set());
      usos.get(referencia).add(quem);
      return { ok: true, motor: motor.nome, imagemId: img.id, referencia, imagem: img };
    },
    /** Copia o projeto para uma pasta temporária (a execução principal usa; a prova faz a própria cópia). */
    copiar(dir) {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'contraprova-iso-'));
      const raiz = path.join(tmp, 'projeto');
      try {
        const info = copiarParaConteiner(dir, raiz);
        contexto.registrarCopia(info);
      } catch (e) {
        fs.rmSync(tmp, { recursive: true, force: true });
        throw e;
      }
      return { raiz, remover: () => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) };
    },
    registrarCopia(info) {
      copias.quantidade += 1;
      for (const n of info.omitidosDeAmbiente) copias.omitidosDeAmbiente.add(n);
      for (const n of info.dependenciasCopiadas) copias.dependenciasCopiadas.add(n);
      copias.linksOmitidos = Math.max(copias.linksOmitidos, info.linksOmitidos);
      copias.linksPreservados = Math.max(copias.linksPreservados, info.linksPreservados);
    },
    descrever: () => ({
      modo,
      origemDoModo,
      isolamento: motor.ok,
      indisponivel: motor.ok ? null : motor.motivo,
      motor: motor.ok ? { nome: motor.nome, versao: motor.versao } : null,
      imagens: [...imagens].map(([referencia, img]) => ({
        ...(img.ok
          ? { referencia, id: img.idCompleto, repoDigests: img.repoDigests, sistema: img.sistema, arquitetura: img.arquitetura, fixadaPorDigest: img.fixadaPorDigest }
          : { referencia, indisponivel: img.motivo }),
        usadaPor: [...(usos.get(referencia) ?? [])].sort(),
      })),
      imagemInformada,
      argumentos: [...ARGUMENTOS_FIXOS_DO_CONTEINER, `--user=${usuario.id}`, `--mount=type=bind,source=<cópia temporária>,target=${DESTINO_DA_COPIA}`, `--workdir=${DESTINO_DA_COPIA}/<pasta da unidade>`, '--entrypoint=sh <id da imagem> -c "<comando>"'],
      variaveisFixas: VARIAVEIS_FIXAS,
      limites: LIMITES_DO_CONTEINER,
      usuario: usuario.root ? `${usuario.id} (quem chamou o motor é root: o contêiner também roda como root, com todas as capacidades removidas)` : usuario.id,
      copia: {
        descricao: 'o projeto é copiado para uma pasta temporária, que é a única coisa montada no contêiner; a pasta original nunca é montada. Fora da cópia: .git, .env e .env.*, pastas de build, ambientes virtuais do Python e links simbólicos (menos os relativos dentro de node_modules). node_modules e vendor entram.',
        copias: copias.quantidade,
        arquivosDeAmbienteOmitidos: [...copias.omitidosDeAmbiente].sort(),
        dependenciasCopiadas: [...copias.dependenciasCopiadas].sort(),
        linksSimbolicosOmitidos: copias.linksOmitidos,
        linksSimbolicosPreservados: copias.linksPreservados,
      },
      ambiente: herdarAmbiente
        ? 'O ambiente herdado (--herdar-ambiente) entra no contêiner, menos as variáveis que descrevem a máquina.'
        : 'O ambiente filtrado do motor entra no contêiner, menos as variáveis que descrevem a máquina (PATH, HOME, pastas temporárias).',
      tabela: TABELA_CONTEINER,
      limitesDaProtecao: LIMITES_DA_PROTECAO,
    }),
  };
  return contexto;
}

/** Execução que não aconteceu porque o isolamento pedido não estava disponível. Nunca vira "sem isolamento". */
export function execucaoBloqueadaPeloIsolamento(comando, motivo) {
  return {
    id: null,
    comando,
    codigo: null,
    codigoDeSaida: null,
    tempoEsgotado: false,
    naoExecutavel: false,
    erroDeExecucao: null,
    testesExecutados: null,
    ferramentaAusente: null,
    falhaDeAmbiente: null,
    bloqueioDeIsolamento: motivo,
  };
}
