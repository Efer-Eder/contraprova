# Exemplo: monorepo simples

A raiz tem um `package.json` com `workspaces` e não define `scripts.test`. Há três unidades com marcadores próprios: `packages/soma` e `packages/media` (Node.js, cada uma com seu `scripts.test`) e `servicos/relatorios` (Python, só com `pyproject.toml` e código, sem testes).

O motor descobre as unidades (até 3 níveis de pasta) e, sem `--comando`, executa cada uma separadamente, com o adaptador do ecossistema dela e no diretório dela, com a prova de eficácia de cada uma. A raiz não tem código-fonte próprio e é ignorada e declarada no relatório.

Resultado esperado de `verificar`: inconclusivo (código de saída 2), porque `servicos/relatorios` tem código Python sem nenhum teste: não há evidência sobre ela. As duas unidades Node.js são aprovadas por si, mas uma unidade sem evidência impede aprovar o projeto. Rode `contraprova investigar motor/exemplos/monorepo-simples` para ver as unidades sem executar nada.
