# Política de contribuições assistidas por IA

Esta política vale para qualquer contribuição ao Contraprova (PRs, issues, comentários, ADRs, traduções). Ela formaliza a parte de IA do [ADR 0010](docs/adr/0010-metodologia-de-mantenedor-unico.md), que substitui o [ADR 0003](docs/adr/0003-politica-de-contribuicoes-assistidas-por-ia.md).

A exigência de **divulgar o uso de IA** vale para contribuições externas, isto é, de quem não é mantenedor. O mantenedor está isento dela, como na [política do Ghostty](https://github.com/ghostty-org/ghostty/blob/main/AI_POLICY.md), cujas regras valem só para contribuições externas. As outras regras (responsabilidade humana, nada de evidência inventada, fontes verdadeiras, agentes sem `Signed-off-by`) valem para todos.

## Resumo

1. Usar IA é permitido, desde que haja uma pessoa responsável.
2. Quem contribui é o autor e responde por tudo o que envia; precisa entender e saber defender a mudança.
3. Quem não é mantenedor divulga o uso de IA na descrição do PR e nos formulários de issue (ferramenta e extensão do uso).
4. Evidências (logs, resultados, saídas de comando) e fontes nunca podem ser inventadas.
5. Agentes nunca adicionam `Signed-off-by`.
6. Agentes a serviço do mantenedor podem abrir branch, PR e issue e mesclar com os checks verdes. Agentes de terceiros só agem com aprovação de quem os opera.
7. Contribuição claramente não revisada pelo autor pode ser fechada sem revisão detalhada.

## O que é permitido

- Usar assistentes e agentes de IA para pesquisar, rascunhar, revisar, traduzir, resumir, programar ou sugerir correções.
- Usar IA para entender o repositório e preparar uma contribuição que você revisa e assume.

## O que é exigido

- **Humano responsável.** Uma pessoa lê, entende e assume o conteúdo. Você é o autor.
- **Entendimento.** Você precisa saber explicar e defender cada parte da mudança, sem delegar a resposta à IA.
- **Divulgação (contribuições externas).** Se você não é mantenedor, informe na descrição do PR e nos formulários de issue que usou IA, qual ferramenta e em que extensão (veja [como divulgar](#como-divulgar)).
- **Direito de contribuir.** Você precisa ter o direito de contribuir o conteúdo sob a licença do projeto e, se a contribuição é externa, certificar isso pelo DCO (`git commit -s`). Não envie conteúdo copiado de fontes cuja licença você desconhece, nem saída de IA que reproduza material protegido.
- **Fontes verdadeiras.** Todo link, citação, número e referência deve ter sido conferido. Referência inexistente ou inventada é um defeito grave.
- **Evidência real.** Logs, resultados de testes, saídas de comandos e capturas apresentados como evidência devem ter sido produzidos de fato. Nunca invente nem "reconstitua" evidências.

## O que não é aceito

- Contribuição que o autor claramente não revisou: texto genérico, erros evidentes, referências que não existem, descrição que não corresponde à mudança.
- Evidências, logs, resultados ou fontes inventados ou não verificados apresentados como reais.
- `Signed-off-by` adicionado por um agente.
- Uso de IA em issues `good first issue`. Esse rótulo é reservado a pessoas que estão aprendendo: não deve ser resolvido por agentes nem com conteúdo majoritariamente de IA.
- Conteúdo que você não tem direito de contribuir sob a licença do projeto.
- Ocultar o uso de IA em contribuição externa, quando ele foi relevante.

## Como divulgar

Na descrição do PR, diga em poucas linhas a ferramenta, para que foi usada e o que você revisou. Exemplo:

```text
Uso de IA: sim.
Ferramenta: assistente de IA de uso geral.
Extensão: rascunho inicial do teste e sugestão de casos. Reescrevi o
teste final e rodei npm test.
Revisão: li o diff completo e consigo explicar cada alteração.
```

Se não usou IA, escreva "Uso de IA: não". O template de PR e os formulários de issue têm um campo para isso. O mantenedor pode deixá-lo em branco no PR e escolhe a opção "Sou mantenedor (isento da divulgação)" nas issues. Divulgar não é motivo de punição: o objetivo é transparência.

## Agentes

Um agente que trabalha neste repositório segue o [AGENTS.md](AGENTS.md) e os documentos em [docs/agentes/](docs/agentes/README.md).

- **Agentes a serviço do mantenedor**, em tarefa pedida por ele, podem abrir branch, PR e issue e mesclar por squash quando todos os checks obrigatórios estiverem verdes. Nunca usam bypass do ruleset nem push forçado na `main`.
- **Agentes de terceiros**, por exemplo o agente de um contribuidor externo, não abrem PR, issue nem comentário sem aprovação de quem os opera. Quem opera responde por tudo o que o agente produz.
- Nenhum agente enfraquece esta política, os workflows de verificação ou as proteções do repositório para fazer um PR passar.
- Agentes não atuam em issues `good first issue`.

## Signed-off-by

O `Signed-off-by` do [DCO 1.1](https://developercertificate.org/) é uma certificação feita por uma pessoa de que ela tem o direito de contribuir, e é exigido das contribuições externas; os commits do mantenedor não o levam ([ADR 0008](docs/adr/0008-escopo-do-dco.md)). **Agentes de IA nunca adicionam `Signed-off-by`.** Um commit com `Signed-off-by` de agente é tratado como não certificado.

## Contribuições de baixa qualidade

- Contribuição claramente não revisada pelo autor pode ser **fechada sem revisão detalhada**, com uma explicação curta e um convite para reenviar depois da revisão.
- Reincidência pode levar à restrição de participação, conforme o [Código de Conduta](CODE_OF_CONDUCT.md).
- Evidência inventada é tratada como violação grave, porque ataca o que o projeto defende.
- A decisão é do mantenedor.

## Por que esta política

O Contraprova existe porque ninguém deve confiar num resultado só porque uma IA disse que está certo. A política aplica isso ao próprio repositório: evidência antes de opinião, uma pessoa responsável por cada contribuição e transparência sobre o uso de IA para a revisão calibrar o esforço. Também há um motivo prático: revisar texto não verificado custa tempo de quem mantém.

## Fontes

Esta política foi escrita a partir de práticas de outros projetos, e não é cópia de nenhuma:

- LLVM, [AI Tool Policy](https://llvm.org/docs/AIToolPolicy.html).
- Ghostty, [AI Policy](https://github.com/ghostty-org/ghostty/blob/main/AI_POLICY.md).
- Kernel Linux, [AI Coding Assistants](https://docs.kernel.org/process/coding-assistants.html) e [Generated content](https://docs.kernel.org/process/generated-content.html).
- Estudo [arXiv:2605.16706](https://arxiv.org/abs/2605.16706), que analisou 118 políticas de IA em 1.000 repositórios: 78% permitem o uso, 51% exigem divulgação e 74% exigem um humano no circuito (números lidos no resumo do artigo em 2026-11-27; li só o resumo, não o artigo completo, e não os reanalisei).

Mudanças nesta política entram por PR e ficam no histórico do Git ([GOVERNANCE.md](GOVERNANCE.md)).
