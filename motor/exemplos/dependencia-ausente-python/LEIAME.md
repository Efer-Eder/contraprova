# Exemplo: dependência ausente (Python)

O teste importa um módulo que não está instalado (`modulo_que_nao_existe_cp`). O pytest falha na coleta, antes de rodar qualquer teste.

Defeito proposital: falha de ambiente, não de comportamento. Resultado esperado de `verificar`: inconclusivo (código de saída 2), com o motivo "falha de ambiente, não de comportamento". Os testes do motor pulam este exemplo, com aviso, se o Python ou o pytest não estiver instalado.
