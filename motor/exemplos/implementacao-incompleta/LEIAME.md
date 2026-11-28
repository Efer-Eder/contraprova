# Exemplo: implementação incompleta

Um módulo de pagamento em que só `total` está implementado de verdade. As demais funções parecem prontas, mas `cobrar` lança "not implemented", `estornar` e `enviarRecibo` têm corpo vazio e `frete` devolve um valor fixo, com um TODO e um token de mentira. Os testes só exercitam `total`, então passam.

Defeito proposital: implementação incompleta e simulada que os testes não notam. Resultado esperado de `investigar`: quatro tipos de sinal listados (não implementado, corpo vazio, marcador e nome suspeito), com arquivo e linha. Esses sinais são hipóteses e não mudam a decisão de `verificar`: ela depende só de os testes passarem e de a prova de eficácia detectar defeitos.
