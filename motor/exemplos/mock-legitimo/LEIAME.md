# Exemplo: mock legítimo

A chamada de rede (`cotacao.js`) é trocada por um valor fixo no teste, e o teste confere o resultado do código real (`preco.js`).

Defeito proposital: nenhum. É o mock comum de uma dependência de rede. Resultado esperado de `verificar`: aprovado (código de saída 0), sem nenhuma suspeita de mock.
