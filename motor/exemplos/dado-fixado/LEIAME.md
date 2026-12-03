# Exemplo: dado fixado

A função `precoComDesconto` recebe preço e percentual, não usa nenhum dos dois e devolve sempre 90. O único teste chama com 100 e 10 e espera 90, então passa.

Defeito proposital: valor fixado para o teste passar. Resultado esperado de `verificar`: inconclusivo (código de saída 2), com a suspeita `dado-fixado`.
