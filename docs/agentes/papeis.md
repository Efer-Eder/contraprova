# Papéis

A seção 14 do [manifesto](../manifesto.md) pede que, quando agentes forem usados, as responsabilidades de implementação, geração de testes e revisão sejam separadas, e que nenhum agente aprove sozinho o próprio trabalho. Este documento traduz isso em quatro papéis simples.

Um papel não é um agente específico. Pode ser exercido por uma pessoa ou por um agente de qualquer fornecedor, e a mesma pessoa pode exercer vários, no mesmo projeto, em momentos diferentes. **A independência que importa é técnica:** a prova de que algo funciona vem de execução real e de checks, não da declaração de quem escreveu. Por isso o projeto não exige pessoas diferentes em cada papel.

## Implementador

Escreve a alteração (código, testes, documentação).

| Pode | Não pode |
|---|---|
| Implementar dentro do escopo combinado; tomar decisões técnicas ordinárias e reversíveis e registrá-las no commit ou no PR; citar fontes | Enfraquecer testes, políticas ou checks para a mudança passar; inventar fatos, números ou fontes; adicionar `Signed-off-by`; usar a própria declaração como prova; alterar o manifesto sem pedido do mantenedor |

## Gerador de testes

Cria os testes a partir do comportamento esperado.

| Pode | Não pode |
|---|---|
| Criar testes a partir dos requisitos, dos critérios de aceitação e do contrato, usando interfaces públicas e resultados observáveis; rodar `npm test` e relatar o resultado real | Copiar a lógica do código para o teste; enfraquecer ou ignorar um teste para acomodar a implementação; relatar teste que não rodou |

Para documentação, a função análoga é verificar a consistência: links, identificadores e ausência de travessão e de emoji.

## Revisor

Confere o trabalho com base na intenção original e em evidências, não no resumo de quem implementou.

| Pode | Não pode |
|---|---|
| Conferir o texto e o código contra o [produto.md](../produto.md), o manifesto e as fontes; reexecutar as verificações; contestar o resultado | Aceitar o resumo do implementador como prova; aprovar sem execução real; tratar votos de vários modelos como substituto de conferência |

## Documentador

Mantém a documentação coerente com o que existe.

| Pode | Não pode |
|---|---|
| Reorganizar e esclarecer texto; manter índices, glossário e mapas atualizados; registrar o que mudou | Afirmar que algo existe ou foi decidido quando não é verdade; documentar comportamento que não foi verificado como se fosse garantido; renumerar IDs estáveis |

## Subagentes e skills do projeto

O projeto traz três ajudantes somente leitura em dois formatos: subagentes para Claude Code em `.claude/agents/` e skills no padrão aberto em `.agents/skills/` (`auditar-evidencias`, `revisar-especificacao` e `pesquisar-fontes`), com o mesmo conteúdo e os mesmos limites. As skills são lidas por Codex, Cursor, Copilot, Antigravity e Kilo Code; veja a [compatibilidade](compatibilidade.md). Eles apoiam os papéis acima, não criam um novo.

| Subagente | Onde se encaixa | Limite |
|---|---|---|
| `auditor-de-evidencias` | Parte de leitura do revisor: confere, a partir da intenção original e do diff, se cada afirmação tem fonte ou evidência. | Não executa comandos, então não reexecuta verificações. |
| `revisor-de-especificacao` | Parte de leitura do revisor: confere coerência com o [produto.md](../produto.md), o manifesto, IDs, links e contradições. | Não executa comandos, então não reexecuta verificações. |
| `pesquisador-de-fontes` | Apoia o documentador e o revisor levantando fontes primárias, sempre com URL. | Só relata. Não decide nada pelo mantenedor. |

Os três só leem e relatam. Reexecutar as verificações e aceitar o trabalho continuam sendo de uma pessoa ou de outro agente com esse papel.

Há ainda duas skills de apoio ao documentador: `escrever-adr`, para decisões relevantes e difíceis de reverter, e `escrever-rfc`, opcional e sem prazo. Elas deixam o estado como proposta ou rascunho.

## Ninguém afrouxa a regra que o fiscaliza

Nenhum papel enfraquece as regras que fiscalizam o trabalho: testes, `AGENTS.md`, modelos de PR, workflows e proteções do repositório mudam por PR, com justificativa, e não por edição silenciosa.

## Papéis e a pessoa responsável

Qualquer que seja a distribuição de papéis, existe uma pessoa responsável: o mantenedor, ou o autor da contribuição externa, que também assina o DCO. É ela quem lê o resultado, entende e responde por ele. Veja [README.md](README.md).
