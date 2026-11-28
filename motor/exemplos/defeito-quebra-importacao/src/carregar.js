export async function carregar(nome) {
  const modulo = await import('./plugins/' + nome + '.js');
  return modulo.valor;
}
