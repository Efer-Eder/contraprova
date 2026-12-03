# Exemplo: documentação divergente

O `README.md` manda rodar `npm run build` (o `package.json` não tem esse script) e `node src/servidor.js` (o arquivo não existe). Os testes e a prova passam.

Defeito proposital: documentação que descreve o que não existe. Resultado esperado de `verificar`: aprovado (código de saída 0), porque divergência de documentação é observação e não muda a decisão; o relatório lista as duas divergências com arquivo e linha.
