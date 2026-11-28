# Exemplo: ecossistema sem adaptador (Rust)

Um projeto Rust. O motor reconhece o ecossistema só pelo nome do `Cargo.toml` e ainda não tem adaptador especializado para ele: não sabe inventariar testes Rust nem tem operadores de mutação validados para a linguagem.

Sem `--comando`, `verificar` fica inconclusivo (código de saída 2): "reconhecido como Rust, sem adaptador especializado, e nenhum --comando foi informado".

Com `--comando`, o adaptador genérico executa o comando e usa o código de saída. Para não exigir o Rust instalado, o teste do motor usa um comando que só sai com sucesso (`node -e "process.exit(0)"`). Mesmo com os testes passando, o resultado é inconclusivo e nunca aprovado: a eficácia dos testes não pode ser medida sem adaptador, e isso é falta de medição, não falta de qualidade. Se os testes falharem, a decisão continua sendo bloqueado.
