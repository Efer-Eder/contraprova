# Exemplo: import relativo inexistente

Código pequeno com testes que passam. O arquivo `src/extra.js` importa `./validador-que-nao-existe.js`, que não existe no disco.

Defeito proposital: import relativo para arquivo inexistente. Resultado esperado de `verificar`: inconclusivo (código de saída 2), com a suspeita `import-relativo-inexistente` (arquivo e linha).
