export function total(itens) {
  let soma = 0;
  for (const item of itens) soma += item.preco * item.quantidade;
  return soma;
}

export function cobrar(valor, cartao) {
  throw new Error('not implemented');
}

export function estornar(idDaCobranca) {}

export const enviarRecibo = (email) => {};

// TODO: calcular o frete de verdade
export function frete(cep) {
  const tokenFake = 'abc123';
  return 10;
}
