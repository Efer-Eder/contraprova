# Exemplo: implementação simulada sem teste

Código pequeno com testes que passam. O arquivo `src/pagamento.js` lança "not implemented" e nenhum teste o carrega: um sinal textual sozinho seria só uma pista, mas aqui ele cai num arquivo que nenhum teste exercita.

Defeito proposital: função de pagamento não implementada que parece pronta. Resultado esperado de `verificar`: inconclusivo (código de saída 2), com a suspeita `implementacao-simulada-sem-prova` citando o sinal e a ausência de teste.
