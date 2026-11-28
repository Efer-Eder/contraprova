# Exemplo: monorepo simples

A raiz tem um `package.json` com `workspaces` e não define `scripts.test`. Há três unidades com marcadores próprios: `packages/soma` e `packages/media` (Node.js, cada uma com seu `scripts.test`) e `servicos/relatorios` (Python, só com `pyproject.toml`, sem testes).

O motor descobre as unidades (até 3 níveis de pasta) e o relatório as lista com o ecossistema e o comando de teste detectado de cada uma, marcadas como "não executadas separadamente nesta versão". Nada de dentro delas é executado ainda.

Resultado esperado de `verificar`: inconclusivo (código de saída 2), porque a raiz não tem comando de teste. Rode `contraprova investigar motor/exemplos/monorepo-simples` para ver as unidades sem executar nada.
