# Roadmap

Este roadmap ordena as entregas da CLI do Contraprova. Não tem datas nem números de versão prometidos. A ordem muda conforme os problemas concretos que aparecerem ao usar a ferramenta em projetos reais. O que a ferramenta é, e o estado de cada responsabilidade, está em [docs/produto.md](docs/produto.md).

Os números entre parênteses (R1 a R25) são as 25 responsabilidades listadas em [docs/produto.md](docs/produto.md). Um item só passa a "existe" nesse documento quando há código, teste e verificação reais, e a ferramenta continua dizendo que é alpha, de nível consultivo local.

## Já feito no 0.1

- [x] Comandos `iniciar` (sinônimo `init`) e `verificar` com o sinônimo `check`: o primeiro investiga estrutura, tecnologias e configuração e prepara a fiscalização; o segundo executa as verificações (R1, R24).
- [x] Configuração por projeto em `contraprova.json` (comando de teste e limites), com enfraquecimento dela tratado como suspeita (R1, R19).
- [x] Sinais textuais de implementação vazia, não implementada ou simulada (R4, R5), como hipótese.

Já existe, de forma parcial e heurística (veja [motor/README.md](motor/README.md)): execução real dos testes (R15), prova de eficácia por mutação simples (R16), inventário de testes e de testes ignorados (R9, R10, R11), auditoria de workflows (R19), comparação com `--base` (R11, R20), relatório JSON e Markdown (R21, R22) e decisões com falha segura. Uma investigação com execução real, em 2026-11-28, mostrou que a regra de aprovação desse motor tinha furos (veja [PROGRESS.md](PROGRESS.md)). Por isso a integridade da decisão vem primeiro.

## Agora

Prática contínua em todas as etapas: rodar a CLI nos projetos reais do mantenedor e transformar cada defeito encontrado em projeto de referência com teste de regressão.

### 1. Integridade da decisão

Objetivo: uma aprovação que não possa ser obtida por falha de medição. Os projetos de referência que reproduziram os furos ficam como testes permanentes de regressão. Itens (R15, R16, R17, R21):

- [x] Só mutante válido e detectado conta como detecção. Tempo esgotado e mutante inválido (que não compila ou não importa) ficam em categorias à parte.
- [x] Para aprovar, nenhum mutante válido pode sobreviver no escopo avaliado. Um sobrevivente resulta em inconclusivo, com ele listado, porque só uma pessoa decide se é equivalente.
- [x] Sem nenhum mutante válido, o resultado é inconclusivo: é falta de medição, não falta de qualidade.
- [x] `--sem-prova` nunca aprova.
- [x] Orçamento de mutantes reduzido (por linha de comando ou por `contraprova.json`) nunca aprova, e o relatório diz de onde veio a redução.
- [x] Falha de ambiente na execução principal (dependência ausente, erro de importação ou de coleta) é inconclusivo, não bloqueado.
- [x] Mutante sentinela (cópia sem mudança) e reexecução da base ao fim da prova: se a suíte reage ao ambiente da prova e não ao código, ou deixa de passar, a prova é inválida.
- [x] O relatório diz se a decisão vale para "a alteração" ou para "o projeto inteiro (amostra)".
- [x] Toda aprovação traz a frase de que aprovado vale para o que foi executado e não é garantia de ausência de bugs.

### 2. Segurança básica da execução e, em seguida, isolamento de verdade

Objetivo: proteger arquivos, credenciais, processos, rede, bancos e serviços externos. Uma cópia temporária ou um contêiner não são automaticamente seguros: o relatório diz o que cada modo protege e o que não protege (apoia R25).

- [x] Ambiente filtrado por padrão, repassando só uma lista permitida e o que o projeto declarar.
- [x] `.env` e variantes fora da cópia temporária.
- [x] Pastas de build de frameworks (`.next`, `.nuxt`, `.svelte-kit`, `.turbo`, `.output`, `.parcel-cache`, `target`, `vendor`) ignoradas.
- [x] Isolamento da execução do código analisado em contêiner Docker ou Podman (`--isolamento conteiner`): cópia temporária sem a pasta original, sem rede, sem o ambiente do usuário, imagem oficial fixada por digest que o motor nunca baixa, e sem nunca cair para "sem isolamento". O relatório declara motor, imagem, argumentos e uma tabela do que protege e do que não protege, e a sonda `motor/exemplos/isolamento-sonda` mede arquivos fora da cópia, a pasta original, variáveis de ambiente e rede (a medição é feita só onde o Docker responde; foi rodada no Docker Desktop do Windows).
- [ ] O que o isolamento ainda não cobre: máquina virtual (o contêiner compartilha o kernel), medição por teste de processos da máquina e de limites de CPU e memória, e teste do Podman, do Linux nativo, do macOS e das imagens de Python e Go.

Filtrar o ambiente e omitir `.env` reduz o risco, não o elimina. Sem `--isolamento conteiner` (o padrão), o código analisado roda com as permissões do usuário, e a ferramenta não chama isso de isolamento. Com ele, contêiner reduz o risco e não é garantia.

## Próximo

### 3. Arquitetura de adaptadores por ecossistema (R1, R9, R15, R16)

- [x] Núcleo independente de linguagem. Cada adaptador declara: detecção, execução, leitura do resultado, padrões de teste, de asserção e de teste ignorado, operadores de mutação validados e checagem estática da sintaxe do defeito (`motor/src/ecossistemas/`). Node.js e Python migrados sem mudar o comportamento.
- [x] Adaptador genérico que roda o comando informado e declara o que não consegue verificar, sem mutação em linguagem que não saiba validar. Ecossistemas sem adaptador (Rust, Java, .NET e outros) são só reconhecidos pelo nome do arquivo marcador.
- [x] Descoberta de unidades de monorepo e vários ecossistemas na mesma raiz: o relatório lista as unidades e diz quais ecossistemas reconhecidos não tiveram os testes executados.
- [x] Execução separada por unidade de monorepo e por ecossistema: sem comando único, cada unidade com código roda a suíte dela, com o adaptador dela e no diretório dela, com prova de eficácia e orçamento de defeitos por unidade, e a decisão agrega (bloqueado > inconclusivo > aprovado). `--comando` segue como comando único na raiz.
- [x] Primeiro adaptador além de Node.js e Python: Go.
- [ ] Os próximos adaptadores serão definidos pelo uso real.

### 4. Foco na alteração (R11, R17, R20)

- [x] Linha de base local gravada pelo `iniciar` (`refs/contraprova/base`), usada pelo `verificar` sem `--base`, com o relatório dizendo a base, o motivo e como trocar; mais regras de permissão do Claude Code e instruções no `AGENTS.md` contra afrouxar testes existentes, e o comando `aceitar` (passo da pessoa). Consultivo: veja o [guia](docs/guias/testes-escritos-por-agente.md).
- [x] Escolha automática da base git em `verificar` (`--base` explícito, linha de base do `iniciar`, HEAD com árvore suja, merge-base com a branch padrão; `--sem-base` desliga), com o relatório dizendo a base, o commit, a regra e como trocar.
- [x] Mutantes só nas linhas adicionadas ou modificadas (`git diff -U0`, mais arquivos novos não rastreados), também por unidade e no modo `--isolamento conteiner`. Alteração sem código-fonte ou sem ponto de mutação nas linhas alteradas é inconclusiva (falta de medição).
- [x] Decisão da alteração separada da avaliação do projeto inteiro (`--projeto-inteiro`, em campo e seção próprios; o código de saída segue a alteração).

### 5. Verificações independentes (R13, R14, R6, R7, R8, R5)

- [x] Critérios de aceitação executáveis na chave `criterios` do `contraprova.json` (R13, R14): critério que falha bloqueia, critério que não pôde rodar é inconclusivo, e removê-lo ou afrouxá-lo em relação à base é suspeita. O arquivo continua editável pelo agente (com `--skill-claude`, o `iniciar` põe `Edit(/contraprova.json)` nas regras do Claude Code); o relatório avisa isso.
- [x] Gancho `--gerador "<comando>"` para testes gerados por um comando escolhido por quem usa, a partir dos critérios, da documentação e das assinaturas públicas, rodando numa cópia, sempre como hipótese: nunca aprova e nunca bloqueia, e gerador que falha ou não devolve nada deixa inconclusivo.
- [x] O gerador não lê o corpo da implementação como fonte do comportamento esperado: só nomes públicos e parâmetros são enviados.
- [x] IA opcional, sem fornecedor obrigatório, nunca como base única de aprovação.
- [ ] Em projetos legados sem critérios, gerar a partir de contratos, tipos, invariantes e comportamento observável. O gerador agora recebe também os contratos declarados no código (R14, sem corpo de função), mas invariantes e comportamento observável não são inferidos pelo motor.
- [x] Checagem de imports e dependências pela toolchain e pelo registro de pacotes (R6, R7): pacote importado e não declarado, import relativo inexistente, `go build` e `go vet`, consulta ao registro do npm com `--consultar-registro` e biblioteca padrão do Python pelo próprio Python.
- [x] Checagem de nome importado que o pacote instalado não exporta (R7), por leitura de `exports`, `main`, `types` e `@types` e, com `--carregar-dependencias`, pelo carregamento real. Não decidível vira só observação. Fica de fora a checagem de parâmetros, de chamada de método sobre valor retornado e de comportamento.
- [x] Documentação contra implementação (R8), primeira versão: script de npm, arquivo em `node` ou `python` e link relativo citados no README da raiz. Divergência é observação e não muda a decisão.
- [x] Sinal de implementação simulada cruzado com defeito sobrevivente e com a falta de teste que carregue o arquivo, e dado fixado no caso simples (R5).
- [x] Cruzar com a alegação do agente (R5): JSON de alegações (`--alegacao`, `contraprova-alegacao.json` ou linha na saída do agente no `ciclo`) conferido contra testes, arquivos e comandos executados. Texto livre não é interpretado e alegação confirmada nunca aprova.

## Depois

- [x] Classificação da esteira em comprovado, suspeito, informativo, legítimo e inconclusivo. Um problema comprovado e introduzido pela alteração bloqueia; comprovado que já existia, suspeito e inconclusivo deixam inconclusivo (R19, R20). Leitura de texto, sem interpretar YAML: não executa a esteira nem lê as regras de proteção do repositório.
- [x] Redução do ruído dos sinais textuais, primeira rodada: o nome suspeito dentro de literal de regex e o uso do detector não contam mais (no repositório do próprio Contraprova, de 11 para 5 sinais). Os sinais verdadeiros dos exemplos seguem iguais. Prosa que descreve a regra (comentário, texto) ainda gera sinal.
- [x] Relatório mais claro para quem não é especialista: bloco no topo com o que foi investigado, o que foi executado, o que funcionou, o que não, o que é só hipótese e o que não pôde rodar, cada item apontando para a seção técnica (R21, R22).
- [x] Auditoria de mocks (R12), por leitura de texto em Node.js, Python e Go: suspeita só quando o teste substitui um módulo do próprio projeto e confere a resposta dele; observações para mocks da camada de integração sem teste de integração, valor do mock igual ao esperado e defeito sobrevivente sob mock. Mock de rede, relógio, banco, IA e mock parcial não são suspeita. Medida em três projetos reais de Node.js e TypeScript (ruído no `PROGRESS.md`). O motor não sabe o que o mock devolve em tempo de execução.
- [ ] Detecção mais ampla de bugs, regressões e problemas de segurança e integridade (R17, R18).
- [x] Fluxo automatizado em que o agente corrige e o Contraprova verifica de novo (R23, R24): `ciclo --agente "<comando>"`, com limite de ciclos (padrão 3, máximo 10), tempo limite do agente, parada por falta de progresso e por enfraquecimento da verificação (decisão inconclusiva, nunca aprovada). O agente roda sem isolamento. Testado com agentes falsos em Node.js, não com um agente de IA de verdade.
- [x] Histórico entre execuções (apoia R21): `historico.jsonl` por projeto, com a comparação com a execução anterior. É um arquivo comum, editável pelo agente: não é prova.
- [ ] Publicação do pacote `contraprova` no npm, feita pelo mantenedor com a conta dele. O pacote já é gerado e testado (`npm pack`, instalação offline do tarball) e o passo a passo está em [docs/publicar-no-npm.md](docs/publicar-no-npm.md); a versão 0.1.0 está preparada (sem `"private"`, CHANGELOG fechado em 2026-12-03); falta o `npm publish`, feito pelo mantenedor, e conferir depois.
- [x] Servidor MCP local por stdio (`contraprova mcp`), conforme a especificação 2025-11-25: `investigar`, `verificar` e `relatorio`, sem ferramenta para aceitar a linha de base. Testado por um cliente mínimo que troca as mensagens reais; nenhum cliente de verdade (Claude Code, Cursor) foi testado, e a revisão 2026-07-28 da especificação não está implementada.
- [ ] Integrações com IDEs e executáveis por sistema operacional.

## Mais adiante

- [x] Nível consultivo na esteira, com GitHub Actions (R19, R20): `action.yml` e `.github/workflows/contraprova.yml`. Na CI do PR 25 o job `action (correto)` foi aprovado e o `action (teste-fraco)` ficou inconclusivo, como esperado. O check só impede o merge se o dono do repositório o exigir no ruleset.
- [ ] Nível protegido, com verificador, política e referência fora do alcance do agente, via GitHub App ou ruleset (R25), conforme os níveis de autoridade da [RFC 0001](docs/rfcs/0001-formato-do-produto.md). Hashes guardados no projeto detectam alteração, mas não protegem nada quando o agente pode reescrever o arquivo e o hash. Proteção independente exige uma referência fora do alcance dele.
- [ ] Exceção autorizada, com pessoa autorizada, justificativa, escopo e validade.

## Fora de escopo agora

SaaS, dashboards complexos, contas e autenticação, assinaturas, infraestrutura corporativa, marketplace de extensões, ecossistema gigante de plugins, governança comunitária complexa e qualquer funcionalidade que não ajude a fiscalizar código. A primeira versão não tenta resolver toda a engenharia de software.

## Pendências que não são entregas

- Busca do nome em bases de marcas (INPI e WIPO) e de domínios, tarefa do mantenedor que não bloqueia o desenvolvimento.
- Metas numéricas dos indicadores da seção 25 do manifesto: nenhuma será definida antes de experimentos ([PA-11](docs/perguntas-em-aberto.md)).

> A CLI atual é de nível consultivo local e não será anunciada como proteção inviolável. Quando existir o nível protegido, ele dirá o que consegue e o que não consegue impedir, e qual nível está ativo.
