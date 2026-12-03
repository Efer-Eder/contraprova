# Documentação do Contraprova

O Contraprova é uma ferramenta open source de linha de comando que fiscaliza o trabalho de agentes de IA com evidência real: "Desenvolva com IA. Valide com evidências." Está em versão inicial (alpha), experimental e de nível consultivo local, sem pacote no npm ainda ([ADR 0011](adr/0011-cli-independente-como-produto-principal.md)).

A fonte de verdade é [produto.md](produto.md): o que o produto é, como se usa, as 25 responsabilidades, o escopo e o estado de cada uma. O [manifesto](manifesto.md) guarda os fundamentos e os requisitos técnicos detalhados; onde ele contradisser `produto.md` sobre formato e escopo, vale `produto.md`. A pasta [especificacao](especificacao/README.md) é o detalhamento técnico e continua valendo.

## Como esta documentação se organiza

Segue o [Diátaxis](https://diataxis.fr/), que separa a documentação em tutoriais, guias práticos, referência e explicação. Agora há um produto, então já existe referência de uso no [motor/README.md](../motor/README.md). Tutoriais ainda não existem, e dizemos isso em vez de preencher com texto de enchimento.

| Quadrante | Para quê | Estado hoje | Onde |
|---|---|---|---|
| Tutoriais | Aprender fazendo, por um percurso guiado | Vazio: a CLI ainda é alpha e está mudando | Nenhum |
| Guias práticos | Resolver uma tarefa concreta | Parcial | [README da raiz](../README.md), [testes escritos por agente](guias/testes-escritos-por-agente.md), [agentes](agentes/README.md), [publicar a página](publicar-pagina.md) |
| Referência | Consultar fatos | Preenchido | [motor/README.md](../motor/README.md), [especificacao](especificacao/README.md), [perguntas em aberto](perguntas-em-aberto.md) |
| Explicação | Entender o porquê | Preenchido | [produto](produto.md), [manifesto](manifesto.md), [pesquisa](pesquisa/README.md), [ADRs](adr/README.md) |

## Mapa dos arquivos

### Fonte de verdade

- [produto.md](produto.md): o produto, o uso, as responsabilidades, o escopo e o estado atual.
- [manifesto.md](manifesto.md): fundamentos e requisitos técnicos detalhados (29 seções).
- [perguntas-em-aberto.md](perguntas-em-aberto.md): perguntas técnicas ainda abertas (`PA-xx`).

### Especificação

- [especificacao/README.md](especificacao/README.md): índice e convenções de identificadores.
- [especificacao/principios.md](especificacao/principios.md): os 12 princípios (`P-01` a `P-12`).
- [especificacao/capacidades.md](especificacao/capacidades.md): catálogo de capacidades (`CAP-xx`) por etapa.
- [especificacao/criterios-de-aceitacao.md](especificacao/criterios-de-aceitacao.md): os 16 cenários (`CA-01` a `CA-16`).
- [especificacao/estados-de-decisao.md](especificacao/estados-de-decisao.md): estados de decisão, modo consultivo e modo protegido.
- [especificacao/modelo-de-ameacas.md](especificacao/modelo-de-ameacas.md): ameaças, ativos e limites de confiança.
- [especificacao/fluxo-de-uso.md](especificacao/fluxo-de-uso.md): os 14 passos do fluxo, com diagrama.
- [especificacao/nao-objetivos.md](especificacao/nao-objetivos.md): o que o projeto não é.
- [especificacao/glossario.md](especificacao/glossario.md): termos do manifesto.

### Guias

- [guias/testes-escritos-por-agente.md](guias/testes-escritos-por-agente.md): deixar o agente escrever testes novos sem afrouxar os existentes (linha de base, regras do Claude Code, instruções, `aceitar`).

### Página do projeto

- [publicar-pagina.md](publicar-pagina.md): como a página pública em `site/` é mantida e publicada.

### Decisões e processo

- [adr/README.md](adr/README.md): como funcionam os ADRs, estados e índice.
- [adr/modelo.md](adr/modelo.md): modelo de ADR (MADR 4.0.0).
- [adr/0000-registrar-decisoes-com-madr.md](adr/0000-registrar-decisoes-com-madr.md)
- [adr/0001-idioma-da-documentacao-e-dos-commits.md](adr/0001-idioma-da-documentacao-e-dos-commits.md)
- [adr/0002-licenca-mit-provisoria-e-dco.md](adr/0002-licenca-mit-provisoria-e-dco.md)
- [adr/0003-politica-de-contribuicoes-assistidas-por-ia.md](adr/0003-politica-de-contribuicoes-assistidas-por-ia.md)
- [adr/0004-nome-do-projeto-contraprova.md](adr/0004-nome-do-projeto-contraprova.md)
- [adr/0005-documentacao-antes-do-codigo.md](adr/0005-documentacao-antes-do-codigo.md)
- [adr/0006-agents-md-como-fonte-unica-para-agentes.md](adr/0006-agents-md-como-fonte-unica-para-agentes.md)
- [adr/0007-versionamento-semantico-e-changelog.md](adr/0007-versionamento-semantico-e-changelog.md)
- [adr/0008-escopo-do-dco.md](adr/0008-escopo-do-dco.md)
- [adr/0009-prototipo-executavel-do-motor-em-paralelo.md](adr/0009-prototipo-executavel-do-motor-em-paralelo.md)
- [adr/0010-metodologia-de-mantenedor-unico.md](adr/0010-metodologia-de-mantenedor-unico.md)
- [adr/0011-cli-independente-como-produto-principal.md](adr/0011-cli-independente-como-produto-principal.md)
- [adr/0012-licenca-mit.md](adr/0012-licenca-mit.md)
- [rfcs/README.md](rfcs/README.md): como as RFCs funcionam (opcionais).
- [rfcs/0000-modelo.md](rfcs/0000-modelo.md): modelo de RFC.
- [rfcs/0001-formato-do-produto.md](rfcs/0001-formato-do-produto.md): formato do produto, aceita com mudança.

### Pesquisa

- [pesquisa/README.md](pesquisa/README.md): como o registro funciona.
- [pesquisa/boas-praticas-open-source.md](pesquisa/boas-praticas-open-source.md): práticas pesquisadas em 2026-11-27, o que foi adotado e o que não foi confirmado.
- [pesquisa/nome-e-projetos-semelhantes.md](pesquisa/nome-e-projetos-semelhantes.md): conflitos de nome encontrados.

### Contribuir com agentes de IA

- [agentes/README.md](agentes/README.md): regras gerais.
- [agentes/compatibilidade.md](agentes/compatibilidade.md): matriz de ferramentas de agentes, adaptadores, skills e o que não foi confirmado.
- [agentes/papeis.md](agentes/papeis.md): papéis separados e seus limites.
- [agentes/protocolo-de-entrega.md](agentes/protocolo-de-entrega.md): o que uma entrega contém.
- [agentes/prompts-iniciais.md](agentes/prompts-iniciais.md): textos prontos para qualquer agente.

## Arquivos da raiz do repositório

Mantidos fora desta pasta:

- [CONTRIBUTING.md](../CONTRIBUTING.md): como contribuir.
- [AGENTS.md](../AGENTS.md): fonte única de instruções para agentes.
- [AI_POLICY.md](../AI_POLICY.md): política de contribuições assistidas por IA.
- [GOVERNANCE.md](../GOVERNANCE.md): governança do projeto.
- [ROADMAP.md](../ROADMAP.md): entregas da CLI.
- [PROGRESS.md](../PROGRESS.md): estado real e histórico.
- [SECURITY.md](../SECURITY.md): como reportar problemas de segurança.

## Por onde começar

- Quer entender o produto: leia [produto.md](produto.md). Para os fundamentos, o [manifesto](manifesto.md), começando pelas seções 1, 2 e 4.
- Quer usar a CLI: [motor/README.md](../motor/README.md).
- Quer contribuir com texto: leia [CONTRIBUTING.md](../CONTRIBUTING.md) e o [guia para agentes](agentes/README.md) se usar IA.
- Quer propor uma mudança: abra uma issue ou um PR. Para uma decisão complexa, uma [RFC](rfcs/README.md) ajuda, mas não é obrigatória.
- Quer saber o que não se sabe: [perguntas em aberto](perguntas-em-aberto.md).
