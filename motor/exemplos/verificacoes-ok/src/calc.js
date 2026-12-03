// TODO: aceitar mais de dois números.
export function soma(a, b) {
  return a + b;
}

export function maior(a, b) {
  if (a > b) return a;
  return b;
}

export function versao() {
  return '1.0.0';
}

export function arredondar(valor, casas) {
  const fator = 10 ** casas;
  return Math.round(valor * fator) / fator;
}
