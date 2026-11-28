# Exemplo: Node.js e Python na mesma raiz

Um projeto com `package.json` e `pyproject.toml` ao mesmo tempo. Os dois ecossistemas são reconhecidos, mas nesta versão um único comando de teste é executado: o do primeiro adaptador reconhecido, na ordem fixa Node.js, Python e Go. Aqui é o `npm test`.

Resultado esperado de `verificar`: aprovado (código de saída 0) para o que foi executado, que é o código Node.js. O relatório diz que os testes de Python não foram executados, que a prova de eficácia não introduziu defeitos em `util.py` e que isso impede afirmar qualquer coisa sobre o código Python. Para cobrir o Python, rode `verificar` de novo com `--comando "python -m pytest"`.
