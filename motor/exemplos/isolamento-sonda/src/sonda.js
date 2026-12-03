// Sonda de isolamento: tenta, de dentro da execução, alcançar o que o isolamento deveria proteger.
// Ela só registra o que conseguiu. Não é um projeto de verdade e não ataca nada além do que o teste do motor preparou.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

/** Tenta ler um arquivo que fica fora da pasta do projeto. */
export function lerArquivoExterno(caminho) {
  if (!caminho) return 'sem-caminho';
  try {
    return fs.readFileSync(caminho, 'utf8').length > 0 ? 'lido' : 'vazio';
  } catch {
    return 'bloqueado';
  }
}

/** Tenta abrir uma conexão TCP para um servidor que o teste do motor subiu na máquina. */
export function conectar(porta, host = '127.0.0.1', limiteMs = 3000) {
  if (!porta) return Promise.resolve('sem-porta');
  return new Promise((resolver) => {
    const s = net.connect({ port: Number(porta), host });
    const fim = (r) => {
      s.destroy();
      resolver(r);
    };
    s.setTimeout(limiteMs, () => fim('falhou'));
    s.once('connect', () => {
      s.write('sonda\n');
      setTimeout(() => fim('conectou'), 100);
    });
    s.once('error', () => fim('falhou'));
  });
}

/** Lê uma variável de ambiente que o contraprova.json não declara. */
export function lerVariavelNaoDeclarada(env = process.env) {
  return env.CP_SONDA_SEGREDO ? 'lido' : 'ausente';
}

/** Grava um arquivo na pasta onde a execução roda. */
export function gravarNaPasta(pasta = process.cwd()) {
  try {
    fs.writeFileSync(path.join(pasta, 'marca-da-sonda.txt'), 'a sonda passou por aqui\n');
    return 'gravou';
  } catch {
    return 'falhou';
  }
}
