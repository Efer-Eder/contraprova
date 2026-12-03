# Exemplo: mock do próprio módulo

Dois testes que passam, mas cada um troca a função do módulo pelo mock e depois confere a resposta do mock, não a do código.

Defeito proposital: os testes nunca executam `soma` nem `maior` de verdade. Resultado esperado de `verificar`: inconclusivo (código de saída 2), com a suspeita `mock-do-proprio-modulo` e defeitos introduzidos que sobrevivem.
