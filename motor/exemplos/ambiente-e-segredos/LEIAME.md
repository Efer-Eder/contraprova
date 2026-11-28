# Exemplo: ambiente e segredos

Os testes conferem que uma variável de ambiente do usuário (`CP_SEGREDO_DE_TESTE`) não chega a eles e que um arquivo `.env` não é copiado para a pasta temporária da prova. O `.env` não vem no repositório (o `.gitignore` o ignora): quem roda o exemplo cria um na raiz e define a variável no ambiente para ver o efeito.

Defeito proposital: nenhum. Resultado esperado de `verificar` com a variável definida e um `.env` na raiz: aprovado (código de saída 0), porque o motor repassa só um ambiente filtrado e não copia `.env`. Com `--herdar-ambiente` a variável chega aos testes, o teste de ambiente falha e a decisão é bloqueado.
