# Exemplo: muitas lacunas

Quatro funções e um teste que só cobre a soma. Dos quatro defeitos introduzidos pela prova, um é detectado e três sobrevivem (`maior`, `menor` e `diferenca` não têm teste).

Defeito proposital: cobertura quase nula. Resultado esperado de `verificar`: inconclusivo (código de saída 2). Um defeito que sobrevive é evidência concreta de que uma implementação errada passa nos testes (pode ser equivalente, e só uma pessoa decide), então a decisão não é aprovada e os sobreviventes são listados.
