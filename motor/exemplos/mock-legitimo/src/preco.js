const cotacao = require('./cotacao.js');

exports.precoEmReal = async function precoEmReal(valor) {
  if (valor < 0) throw new Error('Valor negativo');
  const taxa = await cotacao.buscarCotacao();
  return valor * taxa;
};
