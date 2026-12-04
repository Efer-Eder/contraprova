# Definição do produto

> Desenvolva com IA. Valide com evidências.

Este é o documento de referência sobre o que o Contraprova é, como se usa e o que entra no escopo. Foi escrito pelo mantenedor em 2026-11-28 e registra as decisões do [ADR-0011](adr/0011-cli-independente-como-produto-principal.md).

## O que é

O Contraprova é uma ferramenta open source de linha de comando (CLI), independente de agentes de IA, com integrações para Claude Code, Codex, Cursor e outros agentes. **A CLI é o produto principal.** Não é uma skill, um prompt, um agente nem um conjunto de instruções em Markdown.

É software funcional, instalável e executável: investiga projetos, executa verificações reais, produz evidências e emite resultados independentemente do que os agentes declaram. Skills, agentes especializados, servidores MCP, integrações com IDEs e executáveis por sistema operacional complementam o núcleo. Nenhum deles o substitui.

Estado atual: uma CLI em desenvolvimento, em versão inicial (alpha), experimental, de nível consultivo local (recomenda, não impede) e sem pacote publicado no npm (a versão 0.1.0 está preparada e o pacote já é gerado por `npm pack`, mas publicar é passo do mantenedor). O que existe hoje está descrito na seção "As 25 responsabilidades".

## Motivação

Sou vibe coder. Uso agentes de IA para desenvolver e não domino todas as áreas para fiscalizar o resultado manualmente. Não quero ter de dominar cada framework de teste nem revisar cada linha. Também não quero confiar cegamente em uma IA que diz que terminou.

Preciso de algo que investigue o trabalho, questione as conclusões, identifique problemas e exija evidência real. É isso que o Contraprova se propõe a fazer.

## Princípio fundamental

O Contraprova não confia automaticamente em nada do projeto: código, testes, resultados anteriores, documentação, comentários, configurações, dependências, cobertura, CI/CD, declarações de agentes, funcionalidades supostamente implementadas e mecanismos de segurança supostamente existentes.

- Um teste existir não prova que funciona.
- Um teste passar não prova que é eficaz.
- Cobertura alta não prova ausência de bugs.
- Compilar não prova comportamento.
- Uma IA dizer que corrigiu não é evidência.

## Experiência de uso

A experiência que desejo, como referência:

1. Instalar a ferramenta e entrar na pasta do projeto.
2. Rodar `contraprova init`: investiga a estrutura, as tecnologias e a configuração, e prepara a fiscalização.
3. Continuar desenvolvendo com qualquer agente.
4. Rodar `contraprova check`: investiga o estado, analisa as alterações, executa as verificações, audita os testes, gera verificações independentes quando necessário e produz um relatório compreensível.

Os próprios agentes podem rodar a CLI dentro do fluxo deles. Os nomes `init` e `check` são referência da experiência, não obrigação de interface.

Implementação adotada: os comandos canônicos continuam em português (`iniciar`, `verificar`, `investigar`, `provar`, `esteira`, `comparar`), e `init` e `check` são aceitos como sinônimos de `iniciar` e `verificar`. Existem hoje `iniciar`, `aceitar`, `investigar`, `verificar`, `ciclo`, `mcp`, `provar`, `esteira` e `comparar`. O `iniciar` grava `contraprova.json` (comando de teste e limites), pode instalar a skill no projeto e, num repositório git, grava a linha de base local `refs/contraprova/base` e as instruções para agentes no `AGENTS.md` (com `--skill-claude`, também regras de permissão do Claude Code que travam os testes existentes). O `aceitar` é o passo da pessoa que move a linha de base. A lista completa de comandos e a ajuda do programa ficam em `motor/README.md` e em `node motor/bin/contraprova.js --ajuda`.

## As 25 responsabilidades

Esta é a meta funcional. A coluna "Hoje" diz o que o protótipo (v0.1.0, ainda não publicada) cobre, sem exagero. "Existe" significa que há código e testes para aquilo, não que seja completo ou eficaz em qualquer projeto.

O que existe hoje no motor: detecção de ecossistema (Node.js, Python e Go, cada um por um adaptador) e do comando de teste; inventário de testes; testes ignorados; arquivos de teste sem asserção reconhecível; execução real dos testes, separada por unidade de monorepo e por ecossistema quando não há comando único (cada unidade com código roda a suíte dela e tem a prova dela, e a decisão agrega as unidades); prova de eficácia por mutação simples numa cópia temporária; auditoria heurística de workflows, com cada achado classificado em comprovado, suspeito, informativo, legítimo ou inconclusivo (comprovado e introduzido pela alteração bloqueia); comparação com a base git (escolhida sozinha ou com `--base`) para enfraquecimento de testes e do `contraprova.json`, com defeitos só nas linhas alteradas e a decisão da alteração separada da avaliação do projeto inteiro; configuração por projeto (`contraprova.json`); sinais textuais de implementação incompleta ou simulada (hipóteses; só sobem para suspeita quando cruzados com um defeito sobrevivente ou com a falta de teste que carregue o arquivo); verificações independentes no `verificar` (imports e dependências conferidos no disco e pela toolchain, documentação contra implementação, dado fixado, critérios de aceitação executáveis no `contraprova.json` e gerador de testes opcional, cujos testes são só hipótese); relatório em JSON e Markdown, com um resumo em linguagem simples no topo e a comparação com a execução anterior (`historico.jsonl`, editável e sem valor de prova); auditoria de mocks nos testes; o comando `ciclo`, que chama o agente da pessoa entre verificações e para por falta de progresso, tempo, limite ou enfraquecimento da verificação; servidor MCP local por stdio; GitHub Action consultiva (`action.yml`), que roda a CLI num pull request; decisões aprovado, bloqueado e inconclusivo, com falha segura (erro interno resulta em inconclusivo).

A regra de aprovação foi endurecida no PR 10 (integridade da decisão e segurança básica da execução, com testes de regressão em `motor/testes/`). A execução em contêiner (`--isolamento conteiner`, Docker ou Podman, sobre uma cópia, sem rede, com o relatório dizendo o que protege e o que não protege) existe, com código e testes (`motor/testes/isolamento.test.js`), e foi testada só com Docker Desktop no Windows; o padrão segue sendo `nenhum`, que não é isolamento. Contêiner não é máquina virtual: o isolamento reduz o risco, não é garantia. A ordem das próximas entregas está no [ROADMAP.md](../ROADMAP.md).

Não existe: detecção de alucinação de parâmetro, de tipo de retorno ou de comportamento (o que se confere é pacote, import e nome importado contra o pacote instalado), um gerador de testes próprio (existe o gancho `--gerador` para um comando escolhido por quem usa, sem IA embutida), exceção autorizada, máquina virtual ou outro isolamento além do contêiner, modo protegido e hooks. O servidor MCP local (`contraprova mcp`) existe, com código e teste de protocolo, mas só foi exercitado por um cliente mínimo escrito para o teste; integrações com IDEs e executáveis por sistema operacional não existem.

| # | Responsabilidade | Hoje |
|---|---|---|
| 1 | Investigar projetos existentes e compreender sua estrutura | parcial (ecossistema Node.js, Python e Go, comando de teste, inventário de testes, `iniciar`) |
| 2 | Identificar funcionalidades implementadas e comportamentos esperados | não existe |
| 3 | Diferenciar funcionalidades comprovadas de apenas declaradas | não existe |
| 4 | Detectar implementações incompletas, simuladas ou fictícias | parcial (sinais textuais: erro de "não implementado", TODO, placeholder, mock e stub fora dos testes) |
| 5 | Identificar funções vazias, placeholders, dados fixados artificialmente e comportamentos que só aparentam funcionar | parcial (funções vazias exportadas e corpos só com `pass`; sinal cruzado com defeito sobrevivente ou arquivo que nenhum teste carrega vira suspeita; dado fixado só no caso simples de função que ignora os parâmetros e devolve um literal) |
| 6 | Investigar possíveis alucinações técnicas | parcial (pacote importado e não declarado; com `--consultar-registro`, pacote que o registro do npm diz não existir; nome importado que o pacote instalado não exporta, por leitura estática e, com `--carregar-dependencias`, pelo carregamento real do pacote; o que não se decide vira só observação) |
| 7 | Identificar referências a funções, métodos, bibliotecas, parâmetros e APIs inexistentes | parcial (biblioteca e import relativo inexistentes em Node.js e Python, `go build` e `go vet`; método e parâmetro de pacote não são conferidos) |
| 8 | Detectar inconsistências entre documentação e implementação | parcial (README da raiz que cita script de npm, arquivo em `node` ou `python` ou link relativo inexistente; só observação, não muda a decisão) |
| 9 | Auditar os testes existentes sem presumir que sejam confiáveis | parcial (inventário, testes ignorados, arquivos sem asserção reconhecível, prova por mutação) |
| 10 | Identificar testes superficiais, redundantes, manipulados ou ineficazes | parcial (arquivos sem asserção reconhecível e prova de eficácia por mutação simples) |
| 11 | Detectar assertions enfraquecidas, testes ignorados e verificações removidas | parcial (testes ignorados, comparação com a base, escolhida sozinha ou com `--base`, e com a linha de base gravada pelo `iniciar`) |
| 12 | Identificar mocks que escondem problemas reais de integração | parcial (leitura de texto em Node.js, Python e Go: suspeita só quando o teste substitui um módulo do próprio projeto e confere a resposta desse mesmo módulo; observação para mocks da camada de integração sem teste de integração, valor do mock igual ao esperado e defeito sobrevivente sob mock; mock de rede, relógio, banco e IA e mock parcial nunca são suspeita) |
| 13 | Gerar testes independentes a partir dos requisitos e comportamentos esperados | parcial (critérios de aceitação executáveis escritos por uma pessoa no `contraprova.json`, que bloqueiam quando falham; gancho opcional `--gerador` para testes por IA sem fornecedor fixo, que recebe também os contratos declarados no código (tipos, JSDoc, type hints, docstrings, assinaturas Go), tratados só como hipótese) |
| 14 | Investigar casos extremos, entradas inválidas e condições inesperadas | parcial (só quando alguém escreve o caso como critério executável; o motor não inventa casos extremos) |
| 15 | Executar testes reais e registrar resultados | existe (para o executor de testes do próprio projeto, por unidade de monorepo e por ecossistema quando não há comando único; opcionalmente dentro de um contêiner, com `--isolamento conteiner`) |
| 16 | Verificar se os testes detectam defeitos introduzidos propositalmente | parcial (mutação simples numa cópia temporária, com orçamento de defeitos por unidade) |
| 17 | Identificar bugs e regressões | parcial (falhas na execução real; base git escolhida sozinha e defeitos só nas linhas alteradas, com decisão da alteração separada da do projeto inteiro) |
| 18 | Investigar problemas de segurança e integridade | não existe |
| 19 | Detectar alterações suspeitas em configurações de validação e CI/CD | parcial (auditoria heurística de workflows, com classes; comprovado e introduzido pela alteração bloqueia; é leitura de texto, sem interpretar YAML; a GitHub Action consultiva roda a CLI na esteira, e o check só impede o merge se o dono do repositório o exigir) |
| 20 | Identificar tentativas de contornar mecanismos de fiscalização | parcial (comparação com `--base` ou com a linha de base, regras de permissão do Claude Code contra edição de testes existentes e auditoria de workflows; só consultivo, a regra de Bash é contornável) |
| 21 | Produzir evidências verificáveis | parcial (relatório com o que foi executado, em `.contraprova/`, e histórico entre execuções que o agente pode editar e que não é prova) |
| 22 | Relatórios em linguagem compreensível para não especialistas | parcial (resumo no topo do `relatorio.md` e da saída de texto, com seis listas fixas; o resto do relatório segue técnico) |
| 23 | Orientar os agentes sobre os problemas encontrados | parcial (relatório, skill de integração, o comando `ciclo`, que entrega o relatório ao agente por stdin, e o servidor MCP local, que devolve a decisão e o relatório; nenhum foi testado com um agente de IA real) |
| 24 | Permitir novas verificações após as correções | existe (basta rodar de novo; o comando `ciclo` automatiza com `--agente "<comando>"`, limite de ciclos, parada por falta de progresso, por tempo e por enfraquecimento da verificação) |
| 25 | Integrar-se futuramente a mecanismos protegidos de bloqueio de deploy | não existe |

A classificação das linhas parciais é minha leitura do que o código faz hoje, conferida contra `motor/README.md`. Não a validei com medição, e a eficácia da própria CLI sobre projetos reais não foi medida.

## Princípios de arquitetura

São permanentes: não são funcionalidades e não mudam conforme o que já foi implementado.

- **Independência de stack.** O núcleo não depende de linguagem, framework, arquitetura nem agente. Cada ecossistema entra por um adaptador. O que é desconhecido nunca é aprovado, e o relatório diz o que não pôde ser verificado. A ausência de mutantes válidos é falta de medição, não falta de qualidade.
- **A decisão vale para um escopo declarado.** O relatório diz se a decisão cobre a alteração ou o projeto inteiro.
- **Aprovado não é garantia de ausência de bugs.** Significa que, no que foi executado, nenhuma evidência contrária foi encontrada.
- **Configuração local não reduz o critério em silêncio.** Se o `contraprova.json` ou uma opção da linha de comando afrouxa o critério de aprovação, isso aparece no relatório e a aprovação não é concedida por esse caminho.
- **Isolamento se mede pelo que protege.** Arquivos, credenciais, processos, rede, bancos e serviços externos são tratados um a um, e o relatório diz o que cada modo protege e o que não protege. Uma cópia temporária ou um contêiner não são presumidos seguros.
- **Hash não é proteção quando o agente controla o arquivo.** Um hash guardado no projeto detecta alteração, mas o agente que pode reescrever o arquivo pode reescrever o hash. Proteção independente exige uma referência fora do alcance dele.

## Independência dos testes

O Contraprova questiona os testes existentes, não só os executa.

- Procura casos em que uma implementação incorreta passa.
- Introduz defeitos controlados em ambiente isolado e descarta tudo depois.
- Cria testes independentes a partir de requisitos, contratos e comportamento esperado, sem copiar a lógica do código.
- Quando não dá para saber o comportamento correto, declara a incerteza em vez de inventar um requisito.

## IA e determinismo

IA pode investigar, entender o projeto, gerar testes, achar problemas complexos e explicar. A opinião de um modelo não basta para aprovar. As conclusões se sustentam em ferramentas determinísticas, execução real, reprodução e evidência verificável.

A IA pode auxiliar na investigação. Ela não pode inventar o resultado da investigação.

Não há fornecedor de IA obrigatório. O motor atual não usa nenhum modelo.

## Proteção contra manipulação

O Contraprova investiga alterações que removem testes, enfraquecem verificações, mudam resultados esperados sem justificativa, desativam segurança, reduzem critérios, manipulam relatórios, ocultam erros, alteram pipelines para ignorar falhas ou trocam verificação real por simulação.

Nem toda mudança de teste é fraude. Cada alteração é classificada, com evidência e justificativa, em uma de três categorias:

- **Comprovadamente problemática:** a evidência mostra que a verificação foi enfraquecida ou contornada.
- **Suspeita:** há indício, sem evidência suficiente para afirmar.
- **Legítima:** a mudança se justifica, por exemplo a remoção de um teste de funcionalidade que deixou de existir.

Limites de autoridade: uma ferramenta local não tem autoridade sobre um agente com acesso administrativo à mesma máquina, e não prometo proteção que não se garante. O bloqueio efetivo de deploy usa mecanismos externos (esteira, rulesets, GitHub App), conforme os três níveis de autoridade da [RFC 0001](rfcs/0001-formato-do-produto.md): nível 1, consultivo local; nível 2, consultivo na esteira; nível 3, protegido. O produto deve sempre exibir o nível realmente ativo, nunca o pretendido. Hoje o nível 1 existe e o nível 2 existe só como action consultiva (`action.yml`), que precisa de configuração do dono do repositório (check obrigatório) para impedir um merge; o nível 3 não existe.

## Relatórios

Os relatórios são objetivos, acionáveis e compreensíveis para quem não é especialista. Dizem:

- o que foi investigado e o que foi executado;
- o que funciona e o que não funciona;
- bugs, testes ineficazes e funcionalidades não comprovadas;
- riscos reais e o que é só hipótese;
- as verificações que não puderam rodar;
- o que corrigir;
- se há evidência suficiente para prosseguir.

Não uso métricas ou porcentagens fabricadas. Uma verificação não executada nunca aparece como aprovada.

## Fluxo com agentes

1. A pessoa pede uma funcionalidade.
2. O agente implementa.
3. O Contraprova fiscaliza.
4. O Contraprova apresenta os problemas.
5. O agente corrige.
6. O Contraprova verifica de novo.
7. A pessoa recebe o resultado com evidência.

O fluxo pode ser automatizado, com limite de execuções, tratamento de falhas e proteção contra ciclo infinito de correção. A skill (`skills/contraprova/SKILL.md`) é uma integração, não o produto.

## Escopo inicial e fora de escopo

Escopo inicial: uma CLI funcional, usável em projetos reais, mais as integrações essenciais com agentes. A primeira versão não tenta resolver toda a engenharia de software.

Fora de escopo agora: SaaS, dashboards complexos, contas e autenticação, assinaturas, infraestrutura corporativa, marketplace de extensões, ecossistema grande de plugins, governança comunitária complexa e funcionalidades que não ajudam a fiscalizar código.

## Direção final

Simples de usar, rigoroso na fiscalização, independente nas verificações e transparente sobre os limites. O Contraprova não promete eliminar todos os bugs nem impedir todas as alucinações. Reduz a dependência da confiança cega nos agentes. A evidência real é a base da aprovação. O desenvolvimento é pragmático, incremental e orientado a entregas.

## Como este documento se relaciona com os outros

- Este documento é a fonte de verdade sobre o que o produto é, o formato, o uso, as responsabilidades e o escopo.
- O [manifesto](manifesto.md) guarda os fundamentos e os requisitos técnicos detalhados, no texto original. Em caso de conflito sobre formato e escopo, vale este documento.
- A [especificação](especificacao/README.md) detalha princípios, capacidades, critérios de aceitação, estados de decisão, ameaças, fluxo e glossário.
- Os [ADRs](adr/README.md) registram as decisões relevantes, em especial o [ADR-0011](adr/0011-cli-independente-como-produto-principal.md) (formato) e o [ADR-0010](adr/0010-metodologia-de-mantenedor-unico.md) (metodologia).
- As [perguntas em aberto](perguntas-em-aberto.md) listam as dúvidas técnicas que ainda não foram decididas.
- O [AGENTS.md](../AGENTS.md) traz as instruções para agentes de IA que trabalham no repositório.
