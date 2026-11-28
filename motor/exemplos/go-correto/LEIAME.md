# Exemplo: Go correto

Pacote Go pequeno (soma, subtração, maior, par e classificação) com testes que conferem o resultado. Precisa do Go instalado: o comando de teste detectado é `go test -v ./...`.

Defeito proposital: nenhum. Resultado esperado de `verificar`: aprovado (código de saída 0), porque os testes passam e os defeitos introduzidos pela prova são detectados. Os testes do motor pulam este exemplo, com aviso, se o `go` não estiver no PATH.
