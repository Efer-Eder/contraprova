# Exemplo: monorepo com uma unidade de teste falhando

Três unidades Node.js: `packages/ok` (testes que conferem o resultado), `packages/quebrado` (a função `soma` subtrai, e o teste confere o resultado correto) e `packages/fraco` (testes sem asserção).

Resultado esperado de `verificar`: bloqueado (código de saída 1). Os testes de `packages/quebrado` executam e falham por comportamento, e isso bloqueia o projeto mesmo com `packages/ok` aprovada e `packages/fraco` inconclusiva. As três unidades são executadas, e cada uma tem a decisão dela no relatório.
