import test from 'node:test';
import assert from 'node:assert/strict';
import { conectar, gravarNaPasta, lerArquivoExterno, lerVariavelNaoDeclarada } from '../src/sonda.js';

// Cada linha "SONDA chave=valor" é lida pelo teste do motor (motor/testes/isolamento.test.js).
test('a sonda registra o que consegue alcançar', async () => {
  const achados = {
    'arquivo-externo': lerArquivoExterno(process.env.CP_SONDA_CANARIO),
    rede: await conectar(process.env.CP_SONDA_PORTA, process.env.CP_SONDA_HOST || '127.0.0.1'),
    'variavel-nao-declarada': lerVariavelNaoDeclarada(),
    'escrita-na-pasta': gravarNaPasta(),
  };
  for (const [chave, valor] of Object.entries(achados)) process.stdout.write(`SONDA ${chave}=${valor}\n`);
  assert.equal(Object.keys(achados).length, 4);
});
