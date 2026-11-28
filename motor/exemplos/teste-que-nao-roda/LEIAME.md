# Exemplo: teste que não roda

O código tem um defeito (`soma` subtrai) e existe um teste correto que o pegaria, mas o script `test` do `package.json` só imprime "ok" e nunca executa esse teste.

Defeito proposital: o comando de teste não roda os testes. Um "os testes passaram" aqui não vale nada. Resultado esperado de `verificar --sem-prova`: inconclusivo (código de saída 2), porque sem a prova de eficácia a decisão nunca é aprovada. Com a prova ligada, os defeitos introduzidos não são detectados (o teste nunca roda) e a decisão também é inconclusiva.
