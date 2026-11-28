package calc

// Soma devolve a soma de a e b.
func Soma(a, b int) int {
	return a + b
}

// Subtrai devolve a diferença entre a e b.
func Subtrai(a, b int) int {
	return a - b
}

// Maior devolve o maior entre a e b.
func Maior(a, b int) int {
	if a > b {
		return a
	}
	return b
}

// EhPar diz se n é par.
func EhPar(n int) bool {
	return n%2 == 0
}

// Classifica diz se n é negativo, zero ou positivo.
func Classifica(n int) string {
	if n < 0 {
		return "negativo"
	}
	if n == 0 {
		return "zero"
	}
	return "positivo"
}
