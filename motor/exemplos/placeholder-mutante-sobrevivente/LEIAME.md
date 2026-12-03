# Exemplo: implementação simulada com defeito sobrevivente

O arquivo `src/taxa.js` usa uma taxa de mentira (`TAXA_MOCK`) e o teste só confere que o resultado é um número, então defeitos introduzidos nele sobrevivem.

Defeito proposital: taxa fixa de mentira e teste fraco. Resultado esperado de `verificar`: inconclusivo (código de saída 2), com a suspeita `implementacao-simulada-sem-prova` citando o sinal e o defeito que sobreviveu.
