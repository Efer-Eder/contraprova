# Exemplo: monorepo aprovado

Três unidades com marcador próprio: `packages/calc` (Node.js, testes que conferem o resultado), `servicos/util` (Python, testes `unittest` que conferem o resultado) e `packages/docs` (só um `package.json`, sem código-fonte). A raiz tem `workspaces` e nenhum `scripts.test`. O `contraprova.json` fixa o comando da unidade Python em `unidades` (`python -m unittest`), para não depender do pytest.

Sem `--comando`, o `verificar` executa cada unidade com código separadamente, com o adaptador do ecossistema dela e no diretório dela, e faz a prova de eficácia de cada uma. A raiz e `packages/docs` não têm código-fonte próprio e são ignoradas, e o relatório diz isso.

Resultado esperado de `verificar`: aprovado (código de saída 0), porque as duas unidades com código foram aprovadas. Precisa de Python no PATH.
