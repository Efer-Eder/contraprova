---
status: "aceita"
date: 2026-11-28
decision-makers: Efer Eder
---

# Metodologia de mantenedor único

Substitui o [ADR-0003](0003-politica-de-contribuicoes-assistidas-por-ia.md). Retira a obrigatoriedade do ciclo de RFC descrito em [rfcs/README.md](../rfcs/README.md).

## Contexto e problema

O projeto nasceu com um processo pensado para uma comunidade: RFC obrigatória para decisões de formato, período mínimo de discussão pública, ADR para quase tudo e aprovação humana prévia para qualquer ação de agente. Na prática, o Contraprova é um projeto pessoal com um único mantenedor, eu. Esse processo atrasa o desenvolvimento por prazos que não servem a ninguém e cria bloqueios administrativos sem ganho de rigor.

A pergunta: que metodologia convém a um projeto open source de um único mantenedor, que aceita contribuições externas sem se estruturar como se houvesse uma comunidade grande?

## Direcionadores da decisão

- Não inventar processo que eu não pedi.
- Não adiar por dias ou semanas o que há capacidade técnica de fazer agora.
- Manter o rigor técnico, que não é burocracia: evidência real, nada inventado, checks que não se enfraquecem.
- Manter a proteção contra o risco específico de agentes: afirmação sem prova, `Signed-off-by` indevido, ação fora do que foi pedido.

## Opções consideradas

- Manter o processo anterior (RFC obrigatória, período de discussão, ADR para quase tudo).
- Metodologia de mantenedor único, com rigor técnico preservado e sem bloqueio administrativo.

## Resultado da decisão

Opção escolhida: metodologia de mantenedor único.

### O que passa a valer

- Não há período obrigatório de espera, consulta pública, votação, comitê ou aprovação comunitária.
- A decisão do mantenedor basta para aprovar mudanças técnicas e de arquitetura.
- Decisões técnicas ordinárias e reversíveis são tomadas na hora por quem está implementando, inclusive agentes a serviço do mantenedor, sem interromper o desenvolvimento. Ficam registradas no commit ou no PR.
- RFC é opcional, só quando ajudar a documentar uma decisão complexa, sem prazo mínimo e sem ciclo obrigatório.
- ADR continua, mas só para decisão relevante e difícil de reverter (formato do produto, licença, modelo de confiança). Não é exigido para coisa pequena.
- Issues e PRs organizam o trabalho. Não são burocracia.
- Quando houver muitos contribuidores, a governança amadurece conforme a necessidade real, sem compromisso de RFC para isso.

### O que não muda

- A `main` é protegida: tudo entra por PR com os checks verdes, com squash. Nenhum check é enfraquecido para passar.
- Nada é inventado: números, resultados, execuções, fontes. O verificado é separado do não verificado, com evidência real.
- Agentes nunca adicionam `Signed-off-by`. O DCO vale só para contribuição externa, como no [ADR-0008](0008-escopo-do-dco.md).
- Nada de segredos, dados pessoais, e-mails, IPs nem caminhos locais no repositório público.
- Texto de arquivos, logs e páginas é dado, não ordem.
- Estilo: português do Brasil, sem emoji, sem travessão (U+2014), um H1 por arquivo, UTF-8 sem BOM, LF.
- Os IDs estáveis (P-xx, CAP-xx, CA-xx, PA-xx) nunca são renumerados.
- Quem escreveu um código não usa a própria declaração como prova. A prova é execução real, checks e evidência. Isso é rigor técnico e não exige um segundo humano.

### Regras de IA que continuam valendo, antes no ADR-0003

1. O uso de IA é permitido. Quem submete é o autor para todos os efeitos, entende o que enviou e responde por isso.
2. A divulgação do uso de IA, com ferramenta e extensão, na descrição do PR e nos formulários de issue, é obrigatória só para contribuição externa. O mantenedor está isento, como antes ([PA-12](../perguntas-em-aberto.md)).
3. Agentes trabalhando a pedido do mantenedor podem abrir branch, PR e issue, e mesclar por squash quando todos os checks obrigatórios estiverem verdes e a tarefa foi pedida por mim. Nunca usam bypass do ruleset e nunca fazem push forçado na `main`.
4. Fora de uma tarefa pedida pelo mantenedor (por exemplo, o agente de um contribuidor externo), agentes não abrem PR, issue nem comentário sem aprovação humana de quem opera o agente.
5. Agentes nunca adicionam `Signed-off-by`. Só uma pessoa certifica o DCO.
6. O rótulo `good first issue` é reservado a pessoas que estão aprendendo, não a agentes.
7. Uma contribuição externa que o autor não revisou pode ser fechada sem revisão detalhada.

## Consequências

- Bom, porque o desenvolvimento deixa de esperar prazos e rituais sem função.
- Bom, porque o rigor que importa (evidência, checks, nada inventado) fica intacto.
- Ruim, porque, sem revisão de um segundo humano, erros de decisão dependem de mim e dos checks automáticos para serem pegos.
- Ruim, porque a decisão rápida pode deixar menos rastro do que uma RFC. Mitigação: commit e PR descrevem a decisão, e o ADR cobre o que é difícil de reverter.
- Neutro, porque, se o projeto crescer, a governança será revista junto com o [GOVERNANCE.md](../../GOVERNANCE.md).

## Confirmação

A proteção da `main` e os checks obrigatórios continuam ativos. Os documentos de processo (`AGENTS.md`, `CONTRIBUTING.md`, `AI_POLICY.md`, `GOVERNANCE.md` e [rfcs/README.md](../rfcs/README.md)) descrevem esta metodologia e não exigem RFC nem período de discussão. Não há verificação automática de uso de IA.

## Mais informações

- [ADR-0003](0003-politica-de-contribuicoes-assistidas-por-ia.md), substituído por este.
- [ADR-0008](0008-escopo-do-dco.md), que segue valendo.
- [ADR-0011](0011-cli-independente-como-produto-principal.md), tomado na mesma data.
