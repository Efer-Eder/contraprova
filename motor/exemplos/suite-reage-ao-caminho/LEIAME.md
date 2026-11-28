# Exemplo: suíte que reage ao caminho

Um dos testes falha quando o caminho da pasta de trabalho contém `contraprova-` (o prefixo da pasta temporária onde o motor copia o projeto). No projeto original ele passa.

Defeito proposital: a suíte reage ao ambiente, não ao código. Resultado esperado de `verificar`: inconclusivo (código de saída 2). Os testes passam no original, mas não passam na cópia intacta, então a prova é inválida ("a suíte reage ao ambiente da prova, não ao código").
