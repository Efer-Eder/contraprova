pub fn soma(a: i32, b: i32) -> i32 {
    a + b
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn soma_dois_numeros() {
        assert_eq!(soma(2, 3), 5);
    }
}
