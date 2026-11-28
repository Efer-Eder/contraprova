# Governança

O Contraprova é um projeto open source pessoal, com um único mantenedor: Efer Eder (`@Efer-Eder`). Este documento é curto de propósito. O motivo e o detalhe da decisão estão no [ADR 0010](docs/adr/0010-metodologia-de-mantenedor-unico.md).

## Como as decisões são tomadas

- **A decisão do mantenedor basta.** Ela aprova mudanças técnicas e de arquitetura. Não há período de espera, consulta pública, votação nem comitê.
- **Decisões ordinárias e reversíveis** são tomadas na hora por quem está implementando, inclusive agentes a serviço do mantenedor, e ficam registradas no commit ou no PR.
- **ADR** só para decisões relevantes e difíceis de reverter, como o formato do produto, a licença e o modelo de confiança. Veja [docs/adr/](docs/adr/README.md).
- **RFC é opcional.** Serve para documentar uma decisão complexa quando isso ajudar, sem prazo mínimo e sem ciclo obrigatório. Veja [docs/rfcs/](docs/rfcs/README.md).
- **Issues e PRs organizam o trabalho.** Não são etapas de aprovação.

Contribuições externas são bem-vindas e analisadas com atenção, mas a palavra final é do mantenedor. Veja [MAINTAINERS.md](MAINTAINERS.md).

## O que continua valendo

Isto é rigor técnico, não burocracia:

- A `main` é protegida: tudo entra por PR com os checks obrigatórios verdes e squash merge. Ninguém contorna o ruleset nem faz push forçado na `main`.
- Nenhum check é enfraquecido para um PR passar.
- Nada é inventado: números, resultados, execuções e fontes têm origem real, e o que não foi verificado é dito.
- Quem escreveu um código não usa a própria declaração como prova. A prova é execução real, checks e evidência. Isso não exige um segundo humano.
- Regras de contribuição, política de IA, workflows e proteções do repositório mudam por PR, com justificativa, e não por edição silenciosa.

## Quando o projeto crescer

Se houver muitos contribuidores, a governança amadurece conforme a necessidade real, e não antes. Não há compromisso de um processo futuro específico.
