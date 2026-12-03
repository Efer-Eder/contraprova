# Exemplo: dependência não declarada

Código pequeno com testes que passam. O arquivo `src/relatorio.js` importa o pacote `formatador-de-moeda-brasil-xyz`, que não está no `package.json` e que nenhum teste carrega (o pacote pode ter sido inventado).

Defeito proposital: dependência importada e não declarada. Resultado esperado de `verificar`: inconclusivo (código de saída 2), com a suspeita `dependencia-nao-declarada`. Com `--consultar-registro` o motor pergunta ao registro do npm se o pacote existe (usa a rede, por isso é opcional).
