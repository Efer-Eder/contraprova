# Exemplo: Node.js e Python na mesma raiz

Um projeto com `package.json` e `pyproject.toml` ao mesmo tempo. Os dois ecossistemas são reconhecidos, mas nesta versão um único comando de teste é executado: o do primeiro adaptador reconhecido, na ordem fixa Node.js, Python e Go. Aqui é o `npm test`.

Resultado esperado de `verificar`: inconclusivo (código de saída 2). Os testes Node.js passam e os defeitos são detectados, mas `util.py` é código Python de um ecossistema reconhecido cujos testes não foram executados: "o código de Python não teve testes executados nesta verificação; não há evidência sobre ele". O relatório também diz que a prova não introduziu defeitos em `util.py`. Para cobrir o Python, rode `verificar` com `--comando "python -m pytest"` (ou `comandoDeTeste` no `contraprova.json`) ou rode o motor na pasta dele. Um projeto Node.js com só um arquivo de teste Python solto, sem código-fonte Python, continua podendo ser aprovado.
