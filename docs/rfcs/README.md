# RFCs

Uma RFC (pedido de comentários) é um texto que documenta uma proposta ou uma decisão complexa antes ou durante a implementação. É opcional: não há RFC obrigatória, prazo mínimo de discussão nem ciclo a cumprir ([ADR-0010](../adr/0010-metodologia-de-mantenedor-unico.md)).

## Quando usar

Use uma RFC quando ela ajudar a pensar ou a registrar uma decisão difícil, por exemplo:

- uma mudança de escopo ou de arquitetura com várias alternativas reais;
- uma proposta que afeta princípios, capacidades ou critérios da [especificação](../especificacao/README.md);
- uma decisão que vale a pena discutir com outras pessoas antes de implementar.

Não use para correção de texto, link, formatação ou decisão técnica ordinária e reversível. Isso vai direto em um PR, com a decisão descrita no commit ou no PR.

## Como escrever

Copie [0000-modelo.md](0000-modelo.md) para `NNNN-titulo-em-kebab-case.md` neste diretório, com o próximo número livre, preencha e abra um PR. O mantenedor decide no próprio PR. Se a decisão for relevante e difícil de reverter, ela também vira um [ADR](../adr/README.md).

## Estados

| Estado | Significado |
|---|---|
| rascunho | Em escrita. |
| aceita | O mantenedor decidiu a favor, com ou sem mudanças. |
| rejeitada | Decidida contra. Permanece como registro. |
| retirada | A autora desistiu. |
| substituída | Trocada por outra RFC. |

O estado fica no front matter do arquivo e no índice abaixo.

## Regras de conteúdo

- Toda RFC cita os princípios do manifesto que afeta e, quando propõe um formato ou uma arquitetura, declara os limites de autoridade (seção 28 do [manifesto](../manifesto.md)).
- Nenhuma RFC afirma que algo existe ou foi decidido sem ser verdade. O que não é conhecido entra em "perguntas não resolvidas".
- Contribuições assistidas por IA seguem o [ADR-0010](../adr/0010-metodologia-de-mantenedor-unico.md) e o [guia para agentes](../agentes/README.md).

## Índice

| Número | Título | Estado |
|---|---|---|
| [0000](0000-modelo.md) | Modelo de RFC | modelo, não é uma proposta |
| [0001](0001-formato-do-produto.md) | Formato do produto | aceita com mudança, ver [ADR-0011](../adr/0011-cli-independente-como-produto-principal.md) |
