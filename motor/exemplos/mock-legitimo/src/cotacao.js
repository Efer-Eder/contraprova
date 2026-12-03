exports.buscarCotacao = async function buscarCotacao() {
  const resposta = await fetch('https://cotacao.invalid/usd');
  return resposta.json();
};
