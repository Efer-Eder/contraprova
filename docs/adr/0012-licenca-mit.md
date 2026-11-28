---
status: "aceita"
date: 2026-11-28
decision-makers: Efer Eder
---

# Licença MIT definitiva

Substitui o [ADR-0002](0002-licenca-mit-provisoria-e-dco.md) na parte da licença. A certificação por DCO segue como no [ADR-0008](0008-escopo-do-dco.md). Fecha a [PA-09](../perguntas-em-aberto.md).

## Contexto e problema

O [ADR-0002](0002-licenca-mit-provisoria-e-dco.md) adotou a MIT de forma provisória, com revisão obrigatória antes da primeira versão publicada. A Apache-2.0 foi considerada pela concessão expressa de patentes. A pergunta: manter a MIT ou trocar?

## Direcionadores da decisão

- Consistência com os outros projetos open source do mantenedor, que usam MIT.
- Baixa barreira de entrada e simplicidade do texto.
- Não há contribuição externa hoje, então a troca ainda seria simples, mas nada a justifica.

## Opções consideradas

- Manter a MIT.
- Trocar para a Apache-2.0.

## Resultado da decisão

Opção escolhida: manter a MIT, que deixa de ser provisória. É a mesma licença dos outros projetos do mantenedor, e não há demanda concreta pela concessão expressa de patentes que justifique trocar.

## Consequências

- Bom, porque a licença fica estável e igual à dos outros projetos.
- Ruim, porque a MIT não tem concessão expressa de patentes. Se isso passar a importar, a troca fica mais difícil depois de haver contribuições externas.
- Neutro, porque o DCO continua como no ADR-0008 e o arquivo `LICENSE` não muda.

## Confirmação

O `LICENSE` na raiz traz o texto MIT. A [PA-09](../perguntas-em-aberto.md) passa a decidida.

## Mais informações

- [ADR-0002](0002-licenca-mit-provisoria-e-dco.md), substituído na parte da licença.
- [ADR-0008](0008-escopo-do-dco.md), sobre o DCO.
