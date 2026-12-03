# Exemplo: monorepo com uma unidade de teste fraco

`packages/calc` (Node.js) tem testes que conferem o resultado. `servicos/util` (Python) tem testes `unittest` que só chamam as funções e nunca conferem o resultado. O `contraprova.json` fixa o comando da unidade Python em `unidades` (`python -m unittest`).

Defeito proposital: os testes da unidade Python passam sempre, mesmo com o código quebrado. Resultado esperado de `verificar`: inconclusivo (código de saída 2). A unidade Node.js é aprovada e a unidade `servicos/util` fica inconclusiva, com os defeitos que sobreviveram listados na seção dela. Uma unidade boa não compensa uma unidade fraca. Precisa de Python no PATH.
