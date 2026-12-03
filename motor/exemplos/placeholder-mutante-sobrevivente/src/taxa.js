export function calcularTaxa(valor) {
  if (valor < 0) return 0;
  return valor * 0.1;
}

export function exportarRelatorio(taxa) {
  throw new Error('not implemented');
}
