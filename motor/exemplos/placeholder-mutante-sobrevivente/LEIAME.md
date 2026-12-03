# Exemplo: implementação simulada com defeito sobrevivente

O arquivo `src/taxa.js` tem uma função que lança "not implemented" e outra cujo teste só confere que o resultado é um número, então defeitos introduzidos nele sobrevivem.

Defeito proposital: função não implementada no mesmo arquivo de um teste fraco. Resultado esperado de `verificar`: inconclusivo (código de saída 2), com a suspeita `implementacao-simulada-sem-prova` citando o sinal e o defeito que sobreviveu.
