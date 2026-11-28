# Exemplo: laço infinito

O teste só confere o tipo do resultado (`typeof conta(3) === 'number'`), nunca o valor. Dois defeitos introduzidos escapam dele: `<` virar `>=` (o laço nem roda) e `+` virar `-` (o laço nunca termina e a execução só acaba pelo tempo limite).

Defeito proposital: teste fraco. Resultado esperado de `verificar --tempo-limite 5`: inconclusivo (código de saída 2). O tempo esgotado não conta como defeito detectado (pode ser um laço infinito real, mas não está comprovado) e o defeito que sobreviveu aparece como lacuna.
