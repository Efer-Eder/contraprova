# Exemplo: Go com teste fraco

O mesmo código do exemplo `go-correto`, mas os testes só conferem entradas em que o defeito não muda o resultado (zeros e iguais). Precisa do Go instalado.

Defeito proposital: testes que passam mesmo com o código quebrado. Resultado esperado de `verificar`: inconclusivo (código de saída 2), porque defeitos introduzidos sobrevivem, e as lacunas aparecem no relatório.
