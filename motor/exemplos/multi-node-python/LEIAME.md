# Exemplo: Node.js e Python na mesma raiz

Um projeto com `package.json` e `pyproject.toml` ao mesmo tempo, com código e testes dos dois ecossistemas (Node.js em `src/` e `test/`, Python em `util.py` e `test_util.py`). O `contraprova.json` fixa o comando do Python em `unidades` (`python -m unittest`), para não depender do pytest.

Sem `--comando`, cada ecossistema com código é uma unidade de execução: o Node.js roda `npm test` e o Python roda `python -m unittest`, os dois na raiz, e cada um tem a própria prova de eficácia. Resultado esperado de `verificar`: aprovado (código de saída 0), com as duas unidades aprovadas. Precisa de Python no PATH.

Com `--comando "npm test"` (comando único) o comportamento é o de antes: só o Node.js é executado e o resultado é inconclusivo (código de saída 2), porque `util.py` é código Python de um ecossistema reconhecido cujos testes não foram executados ("o código de Python não teve testes executados nesta verificação; não há evidência sobre ele"). Um projeto Node.js com só um arquivo de teste Python solto, sem código-fonte Python, continua podendo ser aprovado.
