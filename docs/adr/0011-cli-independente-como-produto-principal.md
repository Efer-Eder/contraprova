---
status: "aceita"
date: 2026-11-28
decision-makers: Efer Eder
---

# CLI independente como produto principal

Substitui o [ADR-0009](0009-prototipo-executavel-do-motor-em-paralelo.md). Aceita a [RFC 0001](../rfcs/0001-formato-do-produto.md) com mudança.

## Contexto e problema

A [RFC 0001](../rfcs/0001-formato-do-produto.md) propôs o formato do produto ([PA-01](../perguntas-em-aberto.md)) como camadas em volta de um motor único, com três níveis de autoridade. O [ADR-0009](0009-prototipo-executavel-do-motor-em-paralelo.md) permitiu um protótipo do motor enquanto a RFC era discutida e deixou as perguntas PA-01 a PA-08 abertas.

O protótipo existe, roda e é testado na CI. Mantê-las abertas já não serve ao desenvolvimento. A pergunta: qual é o produto, e que escolhas técnicas ficam decididas para construí-lo?

## Direcionadores da decisão

- O produto precisa produzir evidência por execução real, o que instruções em Markdown não fazem.
- Independência de qualquer agente ou fornecedor de IA ([P-10](../especificacao/principios.md)).
- Honestidade sobre o que existe e sobre os limites de autoridade (seções 15 e 16 do [manifesto](../manifesto.md)).
- Escolhas reversíveis tomadas agora, sem esperar.

## Opções consideradas

- Skill ou agente como produto, com a CLI como detalhe interno.
- CLI independente como produto principal, com integrações que a complementam.
- Serviço hospedado ou GitHub App como primeira entrega.

## Resultado da decisão

Opção escolhida: CLI independente como produto principal. Motivo: só um programa executável produz evidência independente do que o agente declara, e skill, MCP, hooks e esteira passam a ser formas de acioná-lo e de explicar o resultado. A definição completa está em [produto.md](../produto.md).

**Mudança em relação à RFC 0001.** A tese de camadas com motor único e os três níveis de autoridade (consultivo local, consultivo na esteira, protegido) ficam, assim como a regra de exibir sempre o nível realmente ativo. A mudança é deixar explícito que a CLI é o produto principal e que a ordem de construção é a CLI utilizável primeiro, depois as integrações. O roadmap passa a ser por entregas da CLI.

### Estado das perguntas em aberto

| PA | Decisão | Motivo |
|---|---|---|
| PA-01 formato | CLI independente como núcleo, mais integrações: skill no padrão Agent Skills primeiro, depois MCP, hooks, esteira e IDE | É o que produz evidência real e a RFC 0001 já apontava o motor como única camada que produz evidência |
| PA-02 linguagens | CLI em Node.js (versão 22 ou mais nova, JavaScript ESM). Projetos analisados: Node.js e Python primeiro, outros via `--comando` | Já funciona, é testada na CI em Linux e Windows e é simples de distribuir. Reversível |
| PA-03 ferramentas | A CLI roda o executor de testes do próprio projeto e faz a própria mutação simples. Zero dependências de runtime como padrão. Dependência nova é decisão do mantenedor, registrada no PR, quando houver ganho concreto. Stryker, mutmut e semelhantes são avaliados caso a caso | Menos superfície e menos cadeia de suprimentos nesta fase |
| PA-04 arquitetura interna | Motor modular em `motor/src/` (investigar, executar, provar, esteira, comparar, decidir, relatório), política de decisão fixa no código, evidências em `.contraprova/`. Os princípios da RFC 0001 para o nível protegido valem quando ele for construído | É a organização que já existe e funciona |
| PA-05 distribuição | Hoje `npx --yes github:Efer-Eder/contraprova <comando>` e clone. Próximo passo: publicar o pacote `contraprova` no npm na primeira versão utilizável, pelo mantenedor, com a conta dele. Executáveis por sistema operacional ficam para depois | Distribuição simples agora, sem prometer o que não existe |
| PA-06 interfaces | CLI (texto para humanos e `--json`), relatórios `relatorio.md` e `relatorio.json` e skill para agentes. MCP e IDE depois | Atende quem não domina testes sem painel |
| PA-07 modelos | O motor atual não usa modelo de IA. Se usar no futuro, será opcional, sem fornecedor obrigatório, com envio de código só por configuração explícita e nunca como base única de aprovação | Privacidade e neutralidade (seção 13 do manifesto e P-10) |
| PA-08 integração | Primeiro agentes (skill), depois esteira (GitHub Actions, nível 2), depois nível protegido (GitHub App ou equivalente) | Ordem da RFC 0001, do que é mais barato ao mais caro |
| PA-13 idioma | Português do Brasil segue como idioma principal, com README também em inglês. Mensagens da CLI em português do Brasil | Continua o [ADR-0001](0001-idioma-da-documentacao-e-dos-commits.md) |
| PA-14 histórico | Por ora, o histórico são os relatórios por execução em `.contraprova/` e a comparação com `--base`. O histórico entre execuções fica no roadmap | Cobre o necessário agora sem inventar armazenamento |
| PA-15 etapas | O roadmap passa a ser por entregas da CLI, e cada responsabilidade de [produto.md](../produto.md) é colocada numa entrega | O roadmap por etapas do manifesto não atribuía essas capacidades |

PA-09 (licença) é fechada no [ADR-0012](0012-licenca-mit.md). PA-11 (metas numéricas) continua aberta, sem bloquear: nenhuma meta numérica é inventada antes de experimentos. PA-16 a PA-18, vindas da RFC 0001, são perguntas técnicas do nível protegido e não bloqueiam a CLI.

**O que continua valendo do ADR-0009.** A CLI é alpha, experimental e de nível consultivo local: recomenda, não impede. Não há pacote publicado no npm. O modo protegido não existe e não é afirmado.

## Consequências

- Bom, porque o repositório deixa de descrever o projeto como proposta e passa a descrevê-lo como uma CLI em desenvolvimento.
- Bom, porque a ordem de trabalho fica clara: CLI utilizável primeiro.
- Ruim, porque o protótipo vira base do produto, e a reescrita, se vier, custa mais.
- Ruim, porque o nível protegido segue sem existir, e a CLI sozinha não bloqueia nada.
- Neutro, porque as escolhas são reversíveis e podem ser revistas por novo ADR.

## Confirmação

`npm test` e o `node motor/bin/contraprova.js verificar . --sem-prova` rodam na CI e localmente. A documentação não afirma proteção nem pacote publicado. O texto de [produto.md](../produto.md) diz, para cada responsabilidade, se existe, é parcial ou não existe.

## Prós e contras das opções

### Skill ou agente como produto

- Bom, porque é rápido de escrever.
- Ruim, porque não executa nada por conta própria e depende do agente seguir as instruções.

### CLI independente como produto principal

- Bom, porque executa verificações reais e é neutra quanto ao agente.
- Ruim, porque exige instalar e manter um programa.

### Serviço hospedado ou GitHub App primeiro

- Bom, porque permitiria o nível protegido mais cedo.
- Ruim, porque traz operação contínua, custo e credenciais antes de haver algo utilizável ([PA-18](../perguntas-em-aberto.md)).

## Mais informações

- [RFC 0001](../rfcs/0001-formato-do-produto.md), aceita com esta mudança.
- [ADR-0009](0009-prototipo-executavel-do-motor-em-paralelo.md), substituído por este.
- [produto.md](../produto.md), a definição do produto.
- [ADR-0010](0010-metodologia-de-mantenedor-unico.md), que dispensa o ciclo de RFC.
