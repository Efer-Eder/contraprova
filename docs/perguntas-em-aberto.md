# Perguntas em aberto

Perguntas em aberto são dúvidas técnicas reais, registradas para não se perderem. Elas não bloqueiam o desenvolvimento. Quem decide é o mantenedor, e a decisão vira [ADR](adr/README.md) quando for relevante e difícil de reverter ([ADR-0010](adr/0010-metodologia-de-mantenedor-unico.md)). Não é preciso RFC.

Cada pergunta tem identificador estável `PA-xx`, nunca renumerado nem reaproveitado. Em 2026-11-28 decidi a maior parte das perguntas herdadas do manifesto, no [ADR-0011](adr/0011-cli-independente-como-produto-principal.md) e no [ADR-0012](adr/0012-licenca-mit.md). A definição do produto está em [produto.md](produto.md).

## Índice

| ID | Pergunta | Origem | Status |
|---|---|---|---|
| PA-01 | Formato do produto | manifesto, seção 28 | decidida em 2026-11-28, ver [ADR-0011](adr/0011-cli-independente-como-produto-principal.md) |
| PA-02 | Linguagens | manifesto, seção 28 | decidida em 2026-11-28, ver ADR-0011 |
| PA-03 | Ferramentas | manifesto, seção 28 | decidida para a fase atual em 2026-11-28, ver ADR-0011 |
| PA-04 | Arquitetura interna | manifesto, seção 28 | decidida em 2026-11-28, ver ADR-0011 |
| PA-05 | Distribuição | manifesto, seção 28 | decidida em 2026-11-28, ver ADR-0011; publicação no npm pendente |
| PA-06 | Interfaces | manifesto, seção 28 | decidida em 2026-11-28, ver ADR-0011 |
| PA-07 | Modelos | manifesto, seção 28 | decidida em 2026-11-28, ver ADR-0011 |
| PA-08 | Estratégia de integração | manifesto, seção 28 | decidida em 2026-11-28, ver ADR-0011 |
| PA-09 | Licença definitiva | manifesto, seção 28; [ADR-0002](adr/0002-licenca-mit-provisoria-e-dco.md) | decidida em 2026-11-28, ver [ADR-0012](adr/0012-licenca-mit.md) |
| PA-10 | Nome definitivo | manifesto, seção 28; [ADR-0004](adr/0004-nome-do-projeto-contraprova.md) | decidida em 2026-11-27, ver ADR-0004; busca de marcas pendente |
| PA-11 | Metas numéricas | manifesto, seção 25 | aberta, sem bloquear o desenvolvimento |
| PA-12 | Divulgação de uso de IA pelos mantenedores | [ADR-0003](adr/0003-politica-de-contribuicoes-assistidas-por-ia.md) | decidida em 2026-11-27, ver ADR-0003 e [ADR-0010](adr/0010-metodologia-de-mantenedor-unico.md) |
| PA-13 | Idioma de longo prazo | [ADR-0001](adr/0001-idioma-da-documentacao-e-dos-commits.md) | decidida em 2026-11-28, ver ADR-0011 |
| PA-14 | Escopo da capacidade de histórico | manifesto, seção 26 | decidida para agora em 2026-11-28, ver ADR-0011 |
| PA-15 | Etapa das capacidades não listadas na seção 26 | manifesto, seções 11, 13, 16, 17, 22 e 23 | decidida em 2026-11-28, ver ADR-0011 |
| PA-16 | Descoberta e exibição do nível de autoridade ativo | [RFC 0001](rfcs/0001-formato-do-produto.md) | aberta |
| PA-17 | Isolamento de código não confiável em PR de branch interna | [RFC 0001](rfcs/0001-formato-do-produto.md) | aberta |
| PA-18 | Operação e custo da infraestrutura do nível protegido | [RFC 0001](rfcs/0001-formato-do-produto.md) | aberta |

## PA-01 Formato do produto

- **Pergunta:** o produto será uma skill, um agente, um programa independente, uma integração, um serviço ou uma combinação desses formatos?
- **Decisão (2026-11-28):** CLI independente como núcleo e produto principal, mais integrações (skill no padrão Agent Skills primeiro; MCP, hooks, esteira e IDE depois). A [RFC 0001](rfcs/0001-formato-do-produto.md) foi aceita com essa mudança. Ver [ADR-0011](adr/0011-cli-independente-como-produto-principal.md).
- **Status:** decidida em 2026-11-28.

## PA-02 Linguagens

- **Pergunta:** em que linguagens o produto será escrito, e que linguagens de projetos analisados ele suportará primeiro?
- **Decisão (2026-11-28):** CLI em Node.js (versão 22 ou mais nova, JavaScript ESM). Projetos analisados: Node.js e Python primeiro, outros via `--comando`. Reversível. Ver [ADR-0011](adr/0011-cli-independente-como-produto-principal.md).
- **Status:** decidida em 2026-11-28.

## PA-03 Ferramentas

- **Pergunta:** que ferramentas de teste, análise e execução serão usadas ou integradas?
- **Decisão (2026-11-28), para a fase atual:** a CLI roda o executor de testes do próprio projeto e faz a própria mutação simples, com zero dependências de runtime como padrão. Dependência nova é decisão do mantenedor, registrada no PR. Ferramentas externas (Stryker, mutmut e semelhantes) são avaliadas caso a caso. Ver [ADR-0011](adr/0011-cli-independente-como-produto-principal.md).
- **Status:** decidida para a fase atual em 2026-11-28.

## PA-04 Arquitetura interna

- **Pergunta:** como o produto será organizado internamente, incluindo onde ficam as políticas, as referências aprovadas, as evidências e o executor?
- **Decisão (2026-11-28):** motor modular em `motor/src/`, política de decisão fixa no código, evidências em `.contraprova/`. Os princípios da RFC 0001 para o nível protegido (política e referência fora da mudança avaliada, código candidato sem credenciais, execução separada da avaliação, evidência ligada ao commit) valem quando esse nível for construído. Ver [ADR-0011](adr/0011-cli-independente-como-produto-principal.md).
- **Status:** decidida em 2026-11-28.

## PA-05 Distribuição

- **Pergunta:** como o produto será entregue a quem o usa?
- **Decisão (2026-11-28):** hoje `npx --yes github:Efer-Eder/contraprova <comando>` e clone. Próximo passo: publicar o pacote `contraprova` no npm na primeira versão utilizável, pelo mantenedor. Executáveis por sistema operacional ficam para depois. Ver [ADR-0011](adr/0011-cli-independente-como-produto-principal.md).
- **Status:** decidida em 2026-11-28. Não há pacote publicado.

## PA-06 Interfaces

- **Pergunta:** que interfaces o produto terá (linha de comando, conversa com agente, integração com editor, painel, outras)?
- **Decisão (2026-11-28):** CLI (texto para humanos e `--json`), relatórios `relatorio.md` e `relatorio.json` e skill para agentes. MCP e IDE depois. Ver [ADR-0011](adr/0011-cli-independente-como-produto-principal.md).
- **Status:** decidida em 2026-11-28.

## PA-07 Modelos

- **Pergunta:** se e como modelos de linguagem participarão do produto, e quais.
- **Decisão (2026-11-28):** o motor atual não usa modelo de IA. Se usar no futuro, será opcional, sem fornecedor obrigatório, com envio de código só por configuração explícita e nunca como base única de aprovação. Ver [ADR-0011](adr/0011-cli-independente-como-produto-principal.md).
- **Status:** decidida em 2026-11-28.

## PA-08 Estratégia de integração

- **Pergunta:** como o produto se integrará a agentes, editores, repositórios e esteiras de publicação?
- **Decisão (2026-11-28):** primeiro agentes (skill), depois esteira (GitHub Actions, nível 2 consultivo), depois o nível protegido (GitHub App ou equivalente). Ver [ADR-0011](adr/0011-cli-independente-como-produto-principal.md).
- **Status:** decidida em 2026-11-28.

## PA-09 Licença definitiva

- **Pergunta:** qual licença o projeto usará de forma definitiva?
- **Decisão (2026-11-28):** MIT, que deixa de ser provisória. O DCO segue como no [ADR-0008](adr/0008-escopo-do-dco.md). Ver [ADR-0012](adr/0012-licenca-mit.md).
- **Status:** decidida em 2026-11-28.

## PA-10 Nome definitivo

- **Pergunta:** o projeto manterá o nome de trabalho VibeGuard ou adotará outro?
- **Decisão:** decidida em 2026-11-27, ver [ADR-0004](adr/0004-nome-do-projeto-contraprova.md). O projeto passou a se chamar Contraprova. A pesquisa dos conflitos do nome antigo e da disponibilidade dos candidatos está em [nome-e-projetos-semelhantes.md](pesquisa/nome-e-projetos-semelhantes.md).
- **O que continua pendente:** busca em bases de marcas (INPI, WIPO) e de domínios, tarefa do mantenedor que não bloqueia nada. Nomes livres hoje nos registros de pacotes não estão reservados.
- **Status:** decidida em 2026-11-27; busca de marcas pendente.

## PA-11 Metas numéricas

- **Pergunta:** quais metas numéricas de detecção, falsos positivos, tempo e custo o produto terá?
- **Por que importa:** a seção 25 do [manifesto](manifesto.md) lista o que medir, mas diz que metas numéricas devem ser definidas após experimentos com projetos representativos, não inventadas antecipadamente. Alerta também para não otimizar quantidade de testes ou pontuações em detrimento da capacidade real de detectar problemas.
- **O que investigar:** que projetos são representativos; que experimentos são necessários; como medir sem criar incentivo a métricas vazias.
- **Status:** aberta, sem bloquear o desenvolvimento. A regra técnica continua: nenhum documento deste repositório cita meta numérica antes de experimentos.

## PA-12 Divulgação de uso de IA pelos mantenedores

- **Pergunta:** a obrigação de divulgar o uso de IA em contribuições vale também para os mantenedores?
- **Decisão:** decidida em 2026-11-27, ver [ADR-0003](adr/0003-politica-de-contribuicoes-assistidas-por-ia.md). A divulgação é obrigatória só para contribuições externas, e o mantenedor está isento. As demais regras de IA continuam valendo, reafirmadas no [ADR-0010](adr/0010-metodologia-de-mantenedor-unico.md).
- **Status:** decidida em 2026-11-27.

## PA-13 Idioma de longo prazo

- **Pergunta:** a documentação continuará em português do Brasil, com o README também em inglês, ou o projeto adotará inglês como idioma principal?
- **Decisão (2026-11-28):** o português do Brasil continua como idioma principal, com o README também em inglês. As mensagens da CLI são em português do Brasil. Ver [ADR-0011](adr/0011-cli-independente-como-produto-principal.md) e [ADR-0001](adr/0001-idioma-da-documentacao-e-dos-commits.md).
- **Status:** decidida em 2026-11-28.

## PA-14 Escopo da capacidade de histórico

- **Pergunta:** o que exatamente a capacidade "histórico" abrange?
- **Decisão (2026-11-28), para agora:** o histórico são os relatórios por execução em `.contraprova/` e a comparação com `--base`. O histórico entre execuções fica no roadmap. Ver [ADR-0011](adr/0011-cli-independente-como-produto-principal.md).
- **Status:** decidida para agora em 2026-11-28.

## PA-15 Etapa das capacidades não listadas na seção 26

- **Pergunta:** a que etapa pertencem a detecção de alucinações (seção 11), a segurança e privacidade (seção 13), a adoção gradual em projetos legados (seção 22), a autofiscalização (seção 23), a decisão por política (seção 17) e a distinção entre modos consultivo e protegido (seção 16)?
- **Decisão (2026-11-28):** o roadmap passa a ser por entregas da CLI, e cada responsabilidade de [produto.md](produto.md) é colocada numa entrega. Ver [ADR-0011](adr/0011-cli-independente-como-produto-principal.md) e [capacidades.md](especificacao/capacidades.md).
- **Status:** decidida em 2026-11-28.

## PA-16 Descoberta e exibição do nível de autoridade ativo

- **Pergunta:** como o produto descobre, por inspeção da configuração, qual nível de autoridade está realmente ativo (consultivo local, consultivo na esteira ou protegido, como propõe a [RFC 0001](rfcs/0001-formato-do-produto.md)), como o exibe, e como detecta e avisa que a proteção foi removida por quem administra o repositório ou a organização?
- **Por que importa:** as seções 16 e 19 do manifesto pedem que o modo ativo seja exibido e que uma integração não configurada não seja apresentada como proteção ativa. O cenário [CA-14](especificacao/criterios-de-aceitacao.md) depende disso. A seção 15 manda informar o limite quando quem administra pode remover a proteção.
- **O que investigar:** que configurações da plataforma podem ser lidas com segurança e com que permissões; como distinguir proteção removida de proteção nunca configurada; com que frequência reinspecionar.
- **Critérios do manifesto:** transparência (P-05), falha segura (P-04) e as seções 16 e 19.
- **Status:** aberta. Não bloqueia a CLI, que hoje só tem o nível consultivo local.

## PA-17 Isolamento de código não confiável em PR de branch interna

- **Pergunta:** como executar o código candidato sem segredos e sem credenciais capazes de alterar política, referência e evidências quando o PR vem de uma branch interna do repositório, o caso típico de um agente com acesso de escrita, que não tem a proteção que existe para forks?
- **Por que importa:** a seção 15 do manifesto exige que o código candidato não receba credenciais capazes de alterar os controles. A [RFC 0001](rfcs/0001-formato-do-produto.md) registra que quem tem escrita no repositório lê os segredos do repositório e que o sandbox local dos agentes tem limites.
- **O que investigar:** separar o job que executa código do job que avalia a política; execução em ambiente efêmero; o que muda em Windows, onde alguns agentes não têm sandbox nativo.
- **Critérios do manifesto:** isolamento e proteção de políticas (seção 28) e privilégio mínimo (P-09).
- **Status:** aberta. Não bloqueia a CLI.

## PA-18 Operação e custo da infraestrutura do nível protegido

- **Pergunta:** quem opera e paga a infraestrutura necessária ao nível protegido, como um GitHub App, e qual é a infraestrutura mínima?
- **Por que importa:** a [RFC 0001](rfcs/0001-formato-do-produto.md) registra que o caminho documentado para fixar a fonte esperada de um check passa por um GitHub App, e que o nível protegido provavelmente exige um, o que traz hospedagem, credenciais e responsabilidade operacional. O custo é um dos critérios da seção 28.
- **O que investigar:** modelos em que cada usuário opera o próprio App ou o projeto opera um serviço; que dados o App enxerga (privilégio mínimo e privacidade, seção 13); o que acontece com quem não pode ou não quer operar um App.
- **Critérios do manifesto:** custo e facilidade de uso (seção 28) e privacidade (seção 13).
- **Status:** aberta. Não bloqueia a CLI.

## Ambiguidades do manifesto registradas na especificação

Pontos em que o manifesto não permite uma única leitura. Foram tratados do modo mais conservador, sem acrescentar conteúdo:

- "Histórico" não era detalhado no manifesto. Para agora, ver PA-14.
- O manifesto não define quem é "pessoa autorizada" para exceções (seção 17), nem a validade padrão. Continua sem definição, e a exceção autorizada não existe na CLI.
- Os identificadores `CAP-xx` e os vínculos entre cenários, princípios e capacidades são editoriais.
- A atribuição das capacidades não listadas na seção 26 foi resolvida na PA-15.
