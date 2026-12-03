# Exemplo: critério executável que falha

Os testes de unidade passam, mas a linha de comando (`src/cli.js`) soma errado, e nenhum teste a exercita. O `contraprova.json` traz um critério de aceitação executável, escrito como especificação: `node src/cli.js 2 3` deve imprimir `resultado: 5`.

Defeito proposital: comportamento que a especificação executável exige e o código não entrega. Resultado esperado de `verificar`: bloqueado (código de saída 1), porque o critério `cli-soma` falha.
