package calc

import "testing"

// Testes fracos de propósito: só conferem entradas em que o defeito não muda o resultado.

func TestSoma(t *testing.T) {
	if Soma(0, 0) != 0 {
		t.Error("Soma(0, 0) deveria ser 0")
	}
}

func TestSubtrai(t *testing.T) {
	if Subtrai(0, 0) != 0 {
		t.Error("Subtrai(0, 0) deveria ser 0")
	}
}

func TestMaior(t *testing.T) {
	if Maior(1, 1) != 1 {
		t.Error("Maior(1, 1) deveria ser 1")
	}
}

func TestEhPar(t *testing.T) {
	if !EhPar(0) {
		t.Error("EhPar(0) deveria ser verdadeiro")
	}
}

func TestClassifica(t *testing.T) {
	if Classifica(1) != "positivo" {
		t.Error("Classifica(1) deveria ser positivo")
	}
}
