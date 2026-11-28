package calc

import "testing"

func TestSoma(t *testing.T) {
	if got := Soma(2, 3); got != 5 {
		t.Errorf("Soma(2, 3) = %d, quero 5", got)
	}
}

func TestSubtrai(t *testing.T) {
	if got := Subtrai(5, 3); got != 2 {
		t.Errorf("Subtrai(5, 3) = %d, quero 2", got)
	}
}

func TestMaior(t *testing.T) {
	if got := Maior(3, 2); got != 3 {
		t.Errorf("Maior(3, 2) = %d, quero 3", got)
	}
	if got := Maior(2, 3); got != 3 {
		t.Errorf("Maior(2, 3) = %d, quero 3", got)
	}
}

func TestEhPar(t *testing.T) {
	if !EhPar(4) {
		t.Error("EhPar(4) deveria ser verdadeiro")
	}
	if EhPar(3) {
		t.Error("EhPar(3) deveria ser falso")
	}
}

func TestClassifica(t *testing.T) {
	casos := map[int]string{-1: "negativo", 0: "zero", 1: "positivo"}
	for n, quero := range casos {
		if got := Classifica(n); got != quero {
			t.Errorf("Classifica(%d) = %q, quero %q", n, got, quero)
		}
	}
}
