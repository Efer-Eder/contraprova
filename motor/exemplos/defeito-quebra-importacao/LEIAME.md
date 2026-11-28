# Exemplo: defeito que quebra a importação

O módulo `src/carregar.js` monta o caminho de um `import()` com `+`. Trocar esse `+` por `-` não é um defeito que o teste "pegou": faz a importação falhar (`ERR_MODULE_NOT_FOUND`), então o defeito introduzido nem chegou a rodar.

Defeito proposital: nenhum no código; o exemplo existe para a prova. Resultado esperado de `verificar`: os dois defeitos de `carregar.js` são classificados como "inválido" e não contam nem a favor nem contra; o único defeito válido (`soma`) é detectado e a decisão é aprovada (código de saída 0). Sem `soma.js` e o teste dele, não sobra nenhum defeito válido e a decisão é inconclusiva ("não foi possível medir a eficácia dos testes").
