# Contraprova

[![Licença MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-7377F0?style=flat-square)](LICENSE)
[![Estado: alpha experimental](https://img.shields.io/badge/estado-alpha%20experimental-orange?style=flat-square)](ROADMAP.md)

**Desenvolva com IA. Valide com evidências.**

> Nunca confie em uma IA apenas porque ela afirma que seu código funciona. Exija provas.

[English](README.en.md) · [O produto](docs/produto.md) · [Roadmap](ROADMAP.md) · [Motor](motor/README.md) · [Documentação](docs/README.md) · [Como contribuir](CONTRIBUTING.md) · [Página do projeto](https://efer.online/projeto/contraprova/)

<p align="center"><img src="docs/assets/demo-pt.gif" alt="Terminal: os testes passam, mas o Contraprova introduz defeitos numa cópia, nenhum é detectado e a decisão é inconclusiva; depois de asserções de verdade, 5 de 5 defeitos são detectados e a decisão é aprovada" width="100%"></p>

*Saída real da CLI num projeto pequeno montado a partir de [motor/exemplos](motor/exemplos), com `grep` para caber na tela. Como foi gerado: [scripts/readme-gif](scripts/readme-gif/gerar_gif.py).*

O Contraprova é uma ferramenta open source de linha de comando que fiscaliza o trabalho de agentes de IA com evidência real. Ela investiga o projeto, executa verificações de verdade e emite um resultado que não depende do que o agente diz sobre o próprio trabalho. Funciona com qualquer agente (Claude Code, Codex, Cursor e outros), porque a CLI é independente deles.

Eu sou vibe coder: uso agentes para desenvolver e não domino todas as áreas para fiscalizar o resultado à mão. Também não quero confiar cegamente numa IA que diz que terminou. O Contraprova existe para isso: investigar, questionar conclusões, apontar problemas e exigir evidência.

## Estado do projeto

**É uma CLI em versão inicial (alpha), experimental e de nível consultivo local.** Ela recomenda, não impede nada. Ainda não há pacote no npm. Funciona hoje para projetos Node.js, Python e Go (outros, via `--comando`, sem medir a eficácia dos testes), e a análise de testes e de workflows é heurística, podendo errar para os dois lados. Nada aqui deve ser lido como proteção, produto maduro, prazo ou promessa de entrega.

## Como usar agora

Requisito: Node.js 22 ou mais novo. Não há nada para instalar. Na pasta do projeto, direto do GitHub:

```sh
npx --yes github:Efer-Eder/contraprova init
npx --yes github:Efer-Eder/contraprova check
```

`init` (ou `iniciar`) investiga o projeto sem executar nada dele e grava `contraprova.json` com o comando de teste e os limites. Continue desenvolvendo com o seu agente e, depois de cada mudança, rode `check` (ou `verificar`). A partir de um clone deste repositório, o equivalente é `node motor/bin/contraprova.js check <pasta-do-projeto>`, e `--ajuda` mostra todas as opções.

Não existe pacote no npm: esse comando baixa o código deste repositório e o executa na sua máquina. Leia antes de rodar. Por padrão não há isolamento: o código do projeto analisado roda com as suas permissões. Com `--isolamento conteiner` ele roda num contêiner Docker ou Podman, sobre uma cópia, sem rede (contêiner não é máquina virtual: reduz o risco, não é garantia; veja o [motor/README.md](motor/README.md)). Não rode em projeto em que você não confia.

Comandos, códigos de saída, relatórios e limites completos em [motor/README.md](motor/README.md).

### Na esteira do GitHub Actions (nível consultivo)

Este repositório tem uma action em `action.yml`. Num workflow de pull request do seu projeto:

```yaml
on: pull_request
permissions:
  contents: read
jobs:
  contraprova:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@<sha-fixado>
        with:
          fetch-depth: 0
          persist-credentials: false
      - id: cp
        uses: Efer-Eder/contraprova@<sha-ou-tag>
        with:
          falhar-em: bloqueado   # ou inconclusivo, ou nunca
```

Entradas: `diretorio`, `comando`, `base` (padrão: o commit base do PR; `nenhuma` desliga a comparação), `isolamento`, `mutantes` e `falhar-em`. Saídas: `decisao` e `relatorio`. A action publica o resumo no `$GITHUB_STEP_SUMMARY` e envia a pasta `.contraprova/` como artifact. Fixe a action por SHA, como faz com qualquer outra.

Isto é o nível consultivo na esteira, não o protegido. O código roda num runner do GitHub, fora da máquina onde o agente trabalha, mas um agente com acesso ao repositório ainda pode alterar o workflow, a configuração ou os testes, e o motor só compara o que é visível no diff. Para o resultado impedir o merge, o dono do repositório precisa, nas configurações do GitHub, exigir o check por regra de proteção de branch ou ruleset (checks obrigatórios) e restringir quem altera `.github/workflows/` (por exemplo, com CODEOWNERS e revisão obrigatória). O Contraprova não configura isso e o nível protegido continua não existindo. Detalhes e limites em [motor/README.md](motor/README.md#github-actions).

Quer que o agente escreva testes sem afrouxar os que já existem? Veja o [guia de testes escritos por agente](docs/guias/testes-escritos-por-agente.md).

## O que faz hoje

- detecta o ecossistema (Node.js, Python ou Go, cada um por um adaptador) e o comando de teste;
- faz o inventário dos testes, dos testes ignorados e dos arquivos de teste sem asserção reconhecível;
- executa os testes do projeto de verdade e usa o resultado, em vez de acreditar em quem diz que passaram;
- introduz defeitos simples numa cópia temporária do projeto, para ver se os testes percebem (o projeto original não é alterado);
- audita, por heurística, workflows do GitHub Actions que podem fazer falhas passarem;
- compara com uma versão anterior (`--base`) para achar enfraquecimento de testes e do próprio `contraprova.json`;
- aponta sinais de implementação incompleta ou simulada (erro de "não implementado", funções vazias, TODO, placeholder, mock e stub fora dos testes), sempre como hipótese a investigar;
- faz verificações independentes: pacote importado e não declarado, nome importado que o pacote instalado não exporta, alegação do agente contrariada pelos fatos, import relativo para arquivo que não existe, `go build` e `go vet`, README que cita script, arquivo ou link inexistente, sinal de implementação simulada cruzado com a prova e com os testes, função que devolve um valor fixado, e critérios de aceitação executáveis escritos no `contraprova.json` (critério que falha bloqueia). Opcionalmente, `--gerador` roda um comando seu que gera testes, tratados só como hipótese, e `--consultar-registro` pergunta ao registro do npm se o pacote existe;
- audita mocks nos testes: só vira suspeita o teste que substitui um módulo do próprio projeto e confere a resposta desse mesmo módulo; mock de rede, relógio, banco e IA é descrito, não condenado;
- automatiza o fluxo com o seu agente (`ciclo --agente "<comando>"`): verifica, chama o agente com o relatório, verifica de novo, e para por falta de progresso, tempo, limite ou se a rodada do agente enfraqueceu a verificação (nunca aprova nesse caso);
- oferece um servidor MCP local por stdio (`mcp`), com `investigar`, `verificar` e `relatorio`, que não aceita comando, caminho nem aceite da linha de base;
- prepara o projeto com `init` e, com `--com-skill` ou `--skill-claude`, instala a skill para o agente saber rodar a CLI;
- gera `relatorio.md` e `relatorio.json` em `.contraprova/` com a decisão: aprovado, bloqueado ou inconclusivo. Erro interno do motor resulta sempre em inconclusivo (falha segura).

A decisão "aprovado" vale para o que foi executado: significa que, no que rodou, nenhuma evidência contrária foi encontrada, e não é garantia de ausência de bugs. A regra de aprovação está sendo endurecida nesta versão (por exemplo, a eficácia dos testes ainda não é exigida de forma rigorosa), então não trate um "aprovado" desta versão como confiável sem ler o relatório. A ordem do trabalho está no [ROADMAP.md](ROADMAP.md).

## O que ainda não faz

- geração de testes por conta própria (o gancho `--gerador` entrega o trabalho a um comando que você escolhe);
- detecção geral de dados fixados para parecer que funciona (só o caso simples da função que ignora os parâmetros);
- detecção de método ou parâmetro que não existe (só pacote e import inexistentes são conferidos);
- auditoria de mocks além da leitura de texto (o motor não sabe o que o mock devolve na execução);
- exceção autorizada e modo protegido;
- integração por hooks, por IDEs e pacote publicado no npm (a versão 0.1.0 está preparada e o pacote já é gerado com `npm pack`, mas ainda não está no npm: a publicação é passo do mantenedor: veja [docs/publicar-no-npm.md](docs/publicar-no-npm.md); o servidor MCP existe, mas só foi testado com um cliente mínimo escrito para o teste).

O [ROADMAP.md](ROADMAP.md) ordena essas entregas, e o estado de cada uma das 25 responsabilidades da ferramenta está em [docs/produto.md](docs/produto.md). O Contraprova não promete eliminar todos os bugs nem impedir todas as alucinações: reduz a dependência da confiança cega nos agentes, e a aprovação se apoia em evidência real, não na opinião de um modelo. O motor atual não usa nenhum modelo de IA.

## Uso com agentes

A skill em [skills/contraprova/SKILL.md](skills/contraprova/SKILL.md) ensina um agente a rodar a CLI e a explicar o resultado. Ela é integração, não o produto: o núcleo é a CLI. O fluxo pretendido: você pede uma funcionalidade, o agente implementa, o Contraprova fiscaliza, os problemas voltam ao agente, que corrige, e o Contraprova verifica de novo antes de você receber o resultado com evidência.

O repositório também funciona com os agentes de programação mais usados quando você contribui com ele. A matriz de ferramentas está em [docs/agentes/compatibilidade.md](docs/agentes/compatibilidade.md), e as instruções para agentes estão em [AGENTS.md](AGENTS.md).

## Princípios e decisões

A ferramenta parte do princípio de que nada no projeto é verdadeiro só por existir: código, testes, cobertura, documentação, CI e declarações de agentes são alegações a verificar. Teste existir não prova que funciona, e teste passar não prova que é eficaz. Os 12 princípios estão em [docs/especificacao/principios.md](docs/especificacao/principios.md), os quatro estados de decisão (aprovado, bloqueado, inconclusivo, exceção autorizada) em [docs/especificacao/estados-de-decisao.md](docs/especificacao/estados-de-decisao.md) e os fundamentos técnicos no [manifesto](docs/manifesto.md).

Uma ferramenta local não tem autoridade sobre um agente com acesso administrativo à mesma máquina. Por isso o nível atual é consultivo e a CLI mostra isso. Bloqueio efetivo de publicação depende de mecanismos externos (esteira, rulesets, GitHub App), em níveis de autoridade planejados na [RFC 0001](docs/rfcs/0001-formato-do-produto.md).

## Mapa da documentação

| Onde | O que há |
|---|---|
| [docs/produto.md](docs/produto.md) | Fonte de verdade: o que é o produto, uso, responsabilidades e escopo. |
| [motor/](motor/README.md) | A CLI (protótipo alpha): comandos, decisões, limites. |
| [skills/](skills/contraprova/SKILL.md) | Skill para agentes. |
| [ROADMAP.md](ROADMAP.md) | Entregas, em ordem aproximada. |
| [docs/manifesto.md](docs/manifesto.md) | Fundamentos e requisitos técnicos detalhados. |
| [docs/especificacao/](docs/especificacao/README.md) | Detalhamento técnico: princípios, capacidades, critérios, estados, ameaças, fluxo e glossário. |
| [docs/adr/](docs/adr/README.md) | Decisões relevantes. |
| [docs/rfcs/](docs/rfcs/README.md) | Propostas, quando ajudam a documentar uma decisão complexa. |
| [docs/README.md](docs/README.md) | Índice completo. |
| [docs/publicar-no-npm.md](docs/publicar-no-npm.md) | Passo a passo do mantenedor para publicar o pacote. |
| [PROGRESS.md](PROGRESS.md) | Estado real e histórico. |

## Como participar

Contribuições externas são bem-vindas. O projeto tem um único mantenedor e decide rápido. O mais útil agora é rodar a CLI em projetos seus e relatar o que ela acertou e errou, abrir issues e corrigir documentação. O fluxo está em [CONTRIBUTING.md](CONTRIBUTING.md). Contribuições externas são certificadas por DCO (`git commit -s`), e o uso de IA nelas segue a [AI_POLICY.md](AI_POLICY.md).

## Sobre o nome

O projeto nasceu com o nome de trabalho VibeGuard e passou a se chamar Contraprova em 2026-11-27. Na perícia, contraprova é o segundo exame, independente, que confirma ou derruba o primeiro, e é essa a ideia do projeto. A pesquisa está em [docs/pesquisa/nome-e-projetos-semelhantes.md](docs/pesquisa/nome-e-projetos-semelhantes.md) e a decisão no [ADR 0004](docs/adr/0004-nome-do-projeto-contraprova.md). A busca em bases de marcas ainda está pendente.

## Segurança

Para relatar uma vulnerabilidade, veja [SECURITY.md](SECURITY.md). Lembre que, por padrão, a CLI executa o código do projeto analisado sem isolamento (há o modo `--isolamento conteiner`, que não é máquina virtual).

## Licença

[MIT](LICENSE), definitiva ([ADR 0012](docs/adr/0012-licenca-mit.md)). Copyright (c) 2026 Efer Eder.
