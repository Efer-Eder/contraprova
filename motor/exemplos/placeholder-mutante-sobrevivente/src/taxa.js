const TAXA_MOCK = 0.1;

export function calcularTaxa(valor) {
  if (valor < 0) return 0;
  return valor * TAXA_MOCK;
}
