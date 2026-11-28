# Exemplo: dependência ausente

O teste importa um pacote que não está instalado (`pacote-que-nao-existe-cp`). A execução falha antes de qualquer asserção rodar.

Defeito proposital: falha de ambiente, não de comportamento. Resultado esperado de `verificar`: inconclusivo (código de saída 2), com o motivo "falha de ambiente, não de comportamento" e o trecho da saída que a justifica. Não é "bloqueado", porque nenhuma asserção do projeto chegou a falhar.
