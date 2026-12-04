# Progresso

## 2026-12-03: preparação da versão 0.1.0 para o npm

Decisão do mantenedor: preparar a 0.1.0. A publicação (`npm publish`, com 2FA) é passo dele e não foi feita; o pacote **não está no npm**.

- `package.json`: sem `"private": true` e com `version` `0.1.0`. A CLI lê a versão só do `package.json` (`motor/src/cli.js`), então `--versao`, a ajuda, o relatório e o MCP mostram 0.1.0.
- `CHANGELOG.md`: o conteúdo de "Não lançado" virou `0.1.0 - 2026-12-03`, com a seção "Não lançado" vazia no topo.
- `motor/testes/pacote.test.js`: o teste que exigia `private: true` passou a exigir ausência de qualquer tipo de dependência, `files` exato sem testes, exemplos e documentação, `bin` correto e existente. Novo teste: a versão do `package.json` é a do CHANGELOG mais recente e a CLI mostra a mesma.
- Documentação (`docs/publicar-no-npm.md`, `motor/README.md`, `README.md`, `ROADMAP.md`, `docs/produto.md`) ajustada: falta só o `npm publish`; até lá o uso é por `npx --yes github:Efer-Eder/contraprova`. O item de publicação do ROADMAP segue `[ ]`.
- Não verificado: a publicação em si e o comportamento do pacote já no registro.

## 2026-12-03: nomes importados, alegações do agente e contratos para o gerador

### O que mudou

- `motor/src/exportados.js`: lê o que o pacote instalado exporta (`exports` com subcaminhos, `*` e condições, `main`, `module`, `types`, `.d.ts` ao lado, `@types/x`) e compara com os nomes importados. Nome inexistente é suspeita (`nome-inexistente-no-pacote`). O que não dá para decidir (`export =`, `export *` de outro pacote, exportação dinâmica, bundle) vira uma observação agregada e nunca suspeita. Com `--carregar-dependencias` (opcional, executa o código dos pacotes, no máximo 20) o motor carrega o pacote de verdade em Node.js e Python.
- `motor/src/alegacoes.js`: o agente declara o que fez num JSON (`--alegacao`, `contraprova-alegacao.json` na raiz ou uma linha na saída do agente no `ciclo`). Cinco tipos, resultado `confirmada`, `contrariada` ou `nao-verificavel`. Só bloqueia quando o motor executou e divergiu; confirmada nunca aprova. O arquivo fica na raiz porque `.contraprova/` é regravada a cada execução.
- `motor/src/contratos.js`: o gerador passa a receber contratos declarados (tipos, JSDoc, type hints, docstrings, assinaturas Go) com `arquivo:linha`, nunca o corpo das funções.
- Política de decisão na versão 6. Relatório com duas seções novas. `comparar` informa `arquivosAdicionados`.
- Testes novos: `exportados.test.js`, `alegacoes.test.js` e `contratos.test.js`, com casos de falso positivo e de falha de medição (nunca aprova).

### Medição em projetos reais

Rodei `investigar` e `verificar --sem-prova --sem-base` em três projetos meus de tamanhos diferentes, sem `--carregar-dependencias`. Leram 20, 53 e 72 importações e checaram 63, 160 e 179 nomes: 63, 106 e 146 existem, 0, 54 e 33 ficaram sem decisão (pacotes com `export =`, `export *` de outro pacote e `.cjs`). Zero nomes inexistentes e zero suspeitas novas, ou seja, nenhum falso positivo, mas também nenhum acerto real para mostrar. A decisão ficou inconclusiva só por causa do `--sem-prova`. Os projetos não foram alterados.

### Não verificado

- O carregamento com `--carregar-dependencias` em contêiner: os testes novos não exercitam esse caminho.
- Só rodei no Windows. A CI cobre Ubuntu.
- Python: nomes só são conferidos com `--carregar-dependencias`; sem ele não há leitura estática.
- Prova de eficácia dos testes novos sobre o próprio repositório (rodei `verificar . --sem-prova`).

### Próximo passo

Conferir a CI do PR. Medir `--carregar-dependencias` em contêiner e ampliar a leitura estática dos casos que hoje ficam sem decisão.

## 2026-12-03: action consultiva para o GitHub Actions e pacote pronto para o npm

### O que mudou

- `action.yml` na raiz: action composta que chama o motor por `${{ github.action_path }}/motor/bin/contraprova.js`, com `actions/setup-node` e `actions/upload-artifact` fixadas pelos mesmos SHAs que os workflows já usam. Entradas `diretorio`, `comando`, `base` (padrão: commit base do PR), `isolamento`, `mutantes` e `falhar-em`; saídas `decisao` e `relatorio`. Publica o relatório no `$GITHUB_STEP_SUMMARY` e envia `.contraprova/` como artifact. É o nível consultivo na esteira: não impede nada sozinho, e quem pode alterar o workflow ainda pode contorná-lo.
- `.github/workflows/contraprova.yml`: roda a action neste repositório sobre `motor/exemplos/correto` (espera aprovado) e `motor/exemplos/teste-fraco` com `falhar-em: nunca` (espera inconclusivo). É acréscimo de verificação e não é obrigatório.
- `package.json` com `repository`, `homepage`, `bugs`, `keywords` e `author`. `private: true` e a versão `0.0.1` ficam como estão. Teste `motor/testes/pacote.test.js` e `docs/publicar-no-npm.md`.

### Verificado

- `npm pack --dry-run`: 43 arquivos, 173,0 kB comprimido e 583,2 kB descompactado, só `motor/bin`, `motor/src`, `skills`, `package.json`, `LICENSE` e READMEs.
- `motor/testes/pacote.test.js`: instala o tarball numa pasta limpa com `--offline`, roda `--versao` e `verificar` no exemplo correto (aprovado).
- Os dois casos do workflow rodados à mão com a CLI (`--sem-base`): `correto` saiu 0 e `teste-fraco` saiu 2.
- YAML de `action.yml` e do workflow lido com PyYAML.

### Não verificado

- A action em si: não dá para rodar `uses: ./` fora do GitHub. A prova é a CI do pull request.
- A publicação no npm (não feita) e a política de OIDC, lida só na documentação oficial.
- Em outro repositório com `uses: Efer-Eder/contraprova@<ref>`.

### Próximo passo

Conferir o job da action na CI do PR e, só então, marcar o nível consultivo na esteira no [ROADMAP.md](ROADMAP.md). Publicar no npm é decisão do mantenedor ([docs/publicar-no-npm.md](docs/publicar-no-npm.md)).

## 2026-12-03: auditoria de mocks, comando ciclo e servidor MCP

### O que mudou

- Auditoria de mocks (R12) em `motor/src/mocks.js`, para Node.js, Python e Go, por leitura de texto. Suspeita só quando o teste substitui um módulo do próprio projeto, o importa e confere a resposta dele numa asserção. Observações: mock da camada de integração sem teste de integração, valor do mock igual ao esperado e defeito sobrevivente em arquivo coberto por mock. Mock de rede, relógio, banco, IA e mock parcial só entram na contagem.
- Comando `ciclo --agente "<comando>"` (`motor/src/ciclo.js`): verifica, chama o agente com o relatório, verifica de novo. Para por aprovação, falta de progresso, limite (padrão 3, máximo 10), tempo do agente e enfraquecimento da verificação (inconclusivo, nunca aprovado). A base é fixada depois da primeira rodada do agente, para pegar enfraquecimento já commitado. O agente roda sem isolamento.
- Servidor MCP local `contraprova mcp` (`motor/src/mcp.js`), por stdio, especificação 2025-11-25, com `investigar`, `verificar` e `relatorio`. Nenhuma ferramenta recebe caminho ou comando, e não há ferramenta para aceitar a linha de base.
- Documentação: `motor/README.md`, ajuda da CLI, `docs/produto.md`, `ROADMAP.md`, `CHANGELOG.md`, `README.md` e a skill.

### Verificado

- Medida em três projetos reais de Node.js e TypeScript (somente leitura; os relatórios que a primeira rodada gravou neles foram apagados e `git status` ficou limpo): 0 achados nos três. Contagem de mocks: 16 (10 de relógio, 6 de `Math.random`, classe "outro"), 40 (39 de rede, 1 de relógio) e 16 (todos de rede). Nenhum falso positivo, e nenhum verdadeiro: são os mocks legítimos que a regra deveria deixar passar. Isso não mostra que a regra acha mock ruim em projeto real, só que não acusa mock bom.
- Cada parte tem teste com defeito introduzido à mão para confirmar que ele falha quando a regra quebra (`mocks.js`).
- `npm test` no Windows 11 com Node 24, em 2026-12-03: 504 testes, 0 falhas, 0 pulados (23 de mocks, 11 de `ciclo`, 9 de MCP entre eles).
- `verificar . --sem-prova` na raiz: inconclusivo, pelo `--sem-prova` e pelos 3 testes ignorados que já existiam; testes do projeto com código de saída 0 em 458,6 s; 0 suspeitas na comparação e nas verificações independentes. O código de saída do próprio comando não foi lido (o `tail` do pipe o escondeu).
- `markdownlint-cli2 "**/*.md"`: 0 problemas. Busca de travessão (só o título antigo do manifesto, que já existia), emoji, CR e BOM nos arquivos alterados: nada.
- `ciclo` testado com agentes falsos escritos em Node.js (corrige, apaga uma asserção, não muda nada, laço infinito); o MCP, por troca real de mensagens por stdio.

### Não verificado

- O `ciclo` com um agente de IA de verdade e o servidor MCP com um cliente real (Claude Code, Cursor). A revisão 2026-07-28 da especificação MCP não está implementada.
- Mock em Python e Go em projeto real (só os exemplos e os testes do motor).
- A CI (Ubuntu e Windows com Node 22 e 24), `lychee` e `gitleaks`.

### Próximo passo

Usar o `ciclo` e o MCP com um agente de verdade e corrigir o que aparecer.

## 2026-12-03: esteira classificada, resumo para não especialistas e histórico

### O que mudou

- Esteira classificada (R19, R20). Cada achado de `esteira.js` tem classe: `comprovado` (o efeito está escrito no arquivo), `suspeito`, `informativo`, `legitimo` ou `inconclusivo`. Jobs e passos são achados pela indentação, sem interpretar YAML, e o texto em bloco (`run: |`) não conta como chave. O critério de "legítimo" está escrito no código e aparece no relatório: `continue-on-error: true` num job ou passo que não executa o comando de teste e que é de lint, cobertura, documentação, auditoria, publicação ou só de ações publicadas, e `continue-on-error: ${{ matrix.chave }}` quando há perna marcada na matriz. Âncoras de YAML, workflow reutilizável de outro repositório e expressões que o motor não avalia são `inconclusivo`.
- Introduzido ou pré-existente. Com base, o motor lê os mesmos workflows na base e marca cada achado (a contagem importa: um segundo problema igual ao antigo é introduzido). Acrescentei `teste-removido-da-esteira` (comprovado se nenhum workflow executa teste agora, suspeito se outro executa) e `gatilho-pull-request-removido` (suspeito). Decisão: comprovado e introduzido pela alteração **bloqueia**; comprovado que já existia, ou sem base para saber, deixa inconclusivo com o motivo; suspeito e inconclusivo deixam inconclusivo; informativo e legítimo não mudam nada. Sem base, ou com base ilegível, `introduzido` é `null` e nunca vira bloqueio. A política de decisão foi para a versão 5. É uma mudança de comportamento: até aqui os achados da esteira não mexiam na decisão.
- A suspeita `workflow-alterado` da comparação também tem classe. Só pesa (`suspeito`) quando a mudança mexe no gatilho, no comando de teste, em condição ou em tolerância a falha, ou retira algo disso; workflow que não foi lido é `inconclusivo`; passo novo, cache, perna de matriz e job de lint são `informativo` e continuam listados.
- Ruído dos sinais textuais: a palavra dentro de literal de regex, a constante que só guarda o regex e o uso dela (`NOME.test(...)`) deixaram de contar como nome suspeito em JavaScript e TypeScript. Os sinais verdadeiros (`const PLACEHOLDER = 3`, texto `'placeholder'`, `mockUser = {...}`) continuam.
- Resumo em linguagem simples (R21, R22) no topo do `relatorio.md` e da saída de texto: uma frase e seis listas fixas (investigado, executado, funcionou, não funcionou, só hipótese, não pôde rodar), cada item com link para a seção técnica. Saiu só do que o JSON registra. O teste confere ordem, âncoras existentes e ausência de jargão (ele pegou um "workflow" meu na primeira versão).
- Histórico entre execuções: o `verificar` acrescenta uma linha a `historico.jsonl` na pasta de saída (por padrão `.contraprova/`) e o relatório compara com a execução anterior do mesmo projeto: decisão, lacunas novas e resolvidas, contagens. `--sem-historico` desliga. O arquivo é comum e o agente pode editá-lo: o relatório diz isso, ele não é prova e não muda a decisão. A cadeia de sha256 entre linhas só serve para notar edição acidental. A regra `Edit(/.contraprova/**)` que o `iniciar --skill-claude` grava já cobre o arquivo (conferi no código e no teste de trava; não rodei o Claude Code para ver a regra agindo).

### Verificado

- Medida do ruído, antes e depois, com `investigar` sobre a raiz e todos os exemplos (script que soma `investigacao.sinais.total`): antes, 19 sinais (raiz 11, exemplos 8); depois, 13 (raiz 5, exemplos 8). Dos 6 que saíram da raiz, todos eram o detector de placeholder do próprio motor escrito como regex ou o uso dele. Os 5 que ficaram na raiz são prosa que descreve a regra (comentário e texto), que o motor ainda não distingue de uso real. Os 8 dos exemplos não mudaram. O "depois" mede a árvore com os arquivos novos desta mudança, que não acrescentaram sinal.
- `esteira` sobre os 4 workflows deste repositório, com base em `75a6ebd`: 1 achado, `informativo` e pré-existente, em `docs.yml:64`. É verdadeiro: um `|| true` dentro de `$(... | xargs grep ... || true)`, que evita o código de saída 1 do `grep` quando não há ocorrência. Nenhum achado comprovado, suspeito ou inconclusivo.
- `verificar . --sem-prova` na raiz (com a base escolhida sozinha, o merge-base com a `main`): inconclusivo (saída 2), pelo `--sem-prova` e pelos 3 testes ignorados que já existiam; 0 suspeitas na comparação, esteira sem achado de peso, resumo no topo e histórico na primeira execução. Com base, as verificações independentes só olham os arquivos alterados, por isso deu 0 observações (a do `gerar_gif.py` da rodada anterior só aparece sem base).
- Cada regra nova tem teste que falha se a regra é quebrada: mutei três pontos à mão (introduzido sempre verdadeiro, bloqueio também para pré-existente e sem base, comprovado reclassificado como legítimo) e cada um derrubou de 2 a 4 testes. Os falsos positivos têm fixture: workflow saudável com checkout, setup-node com cache, `npm ci`, matriz com perna experimental, lint e cobertura com `continue-on-error`, `|| true` em `rm`, `npm audit` e `npm run coverage`, condição num passo de publicação. Ele não bloqueia nem deixa inconclusivo, com e sem base, e o projeto `correto` com esse workflow é aprovado de ponta a ponta com a prova. Há também teste do caminho por unidade de monorepo.
- `npm test` no Windows 11 com Node 24, em 2026-12-03: 461 testes, 0 falhas, 0 pulados, em 312 s (contêiner e Go rodaram de verdade).
- `markdownlint-cli2 "**/*.md"`: 0 problemas. Script de estilo nos arquivos alterados: sem travessão, CR nem BOM (o símbolo de informação de um comentário antigo em `node.js` cai como emoji no padrão `Extended_Pictographic`, mas não é meu).

### Não verificado

- A CI (Ubuntu e Windows com Node 22 e 24), `lychee` e `gitleaks`.
- A prova de eficácia completa sobre este repositório (`verificar .` sem `--sem-prova`): é lenta e não rodei.
- Workflows de projetos reais de terceiros. A classificação foi escrita e testada com fixtures minhas e com os 4 workflows deste repositório, então falsos positivos e negativos em YAML mais exótico (várias formas de `strategy`, `needs`, scripts que chamam o teste com outro nome) podem existir. Job que executa teste por script de nome neutro cai como suspeito, nunca como legítimo.
- Que o motor leia certo `${{ }}` com condições compostas: só o `matrix.chave` e `matrix.chave == true` são tratados; o resto é inconclusivo.
- O sinal por nome em prosa (comentário e texto que descrevem a regra) segue gerando ruído.
- A regra de deny do Claude Code agindo sobre o histórico (só li o código que a grava).

### Próximo passo

Rodar o `esteira` e o `verificar` com `--base` em dois ou três repositórios reais, ler os achados um a um e ajustar os critérios de legítimo onde errarem.

## 2026-12-03: verificações independentes

### O que mudou

- O `verificar` ganhou um bloco de verificações que não dependem de confiar no código nem nos testes que o agente escreveu (`independentes` no JSON, seção própria no Markdown, linha no resumo do terminal). Suspeita deixa a decisão inconclusiva; observação não muda nada. Tudo que roda algo passa pelo mesmo `executar()`, com o ambiente filtrado e, com `--isolamento conteiner`, dentro do contêiner: sem o motor pedido, nada roda e o resultado é inconclusivo.
- Imports e dependências (R6, R7): em Node.js, pacote importado e não declarado é suspeita (`dependencia-nao-declarada`), declarado e não instalado é observação, e import relativo para arquivo que não existe é suspeita comprovada. Em Python, a biblioteca padrão e as distribuições vêm do Python do projeto (consulta registrada) e o que é ambíguo, como `yaml` e `PyYAML`, é observação. Em Go, `go build` e `go vet` rodam como evidência. O registro do npm só é consultado com `--consultar-registro` (`npm view <pacote> name`, 404 é suspeita, resposta incerta é observação).
- Documentação contra implementação (R8): script de npm, arquivo em `node` ou `python` e link relativo citados no README da raiz. É observação com arquivo e linha.
- Implementação simulada (R5): o sinal de `sinais.js` só vira suspeita (`implementacao-simulada-sem-prova`) quando o mesmo arquivo tem um defeito que sobreviveu à prova ou nenhum teste o carrega, e cita as duas evidências. Também apontei `dado-fixado`: função que ignora os parâmetros e devolve um literal que todos os testes esperam. Só os sinais fortes (`nao-implementado` e `corpo-vazio`) sobem; o sinal por nome (mock, fake, stub, dummy, placeholder), TODO e FIXME nunca sobem sozinhos. O atributo `placeholder` de interface (prop, JSX, CSS `::placeholder`) nem é sinal. Isso veio de uma revisão que rodou o motor em três projetos reais e achou 9 suspeitas falsas por nomes legítimos; os casos viraram fixtures genéricas em `ruido-de-nomes.test.js`, que falhavam antes da correção.
- Critérios de aceitação executáveis (R13, R14): chave `criterios` do `contraprova.json`. Critério que falha bloqueia; critério que não pôde rodar (comando inexistente, tempo esgotado, módulo ausente, isolamento indisponível, saída cortada) é inconclusivo. Remover ou afrouxar um critério em relação à base é suspeita. O `Edit(/contraprova.json)` que o `iniciar --skill-claude` grava já cobre o arquivo inteiro, critérios incluídos, mas é só barreira de agente.
- `--gerador "<comando>"` (R13): o comando roda numa pasta temporária, recebe por stdin os critérios, a documentação e as assinaturas públicas (nunca o corpo das funções), grava testes em `contraprova_gerados/`, e eles rodam numa cópia. É hipótese: nunca aprova e nunca bloqueia; gerador que falha, não existe ou não deixa arquivos deixa inconclusivo.
- Política de decisão na versão 4. O `executar()` aceita `entrada` (stdin) e o contêiner passa `-i` quando há entrada.

### Verificado

- Testes novos: `dependencias.test.js`, `documentacao.test.js`, `criterios.test.js`, `placeholders.test.js`, `gerador.test.js` e `independentes.test.js`, e oito exemplos novos em `motor/exemplos/` (cada um com `LEIAME.md`). Cada regra nova tem um teste de que falha de medição não aprova (critério que não rodou, gerador que falha ou não devolve nada, sinal sem prova), e há casos de falso positivo (TODO sozinho, arquivo carregado por teste, README coerente, constante sem parâmetros).
- `npm test` no Windows 11 com Node 24, em 2026-12-03: 404 testes, 0 falhas, 0 pulados, em 303 s (os testes de contêiner rodaram de verdade, com Docker e a imagem do Node.js já baixada). O teste de contêiner do gerador, dos critérios e dos testes gerados filtra os contêineres pelo pid da execução e confere que nenhum ficou. Um teste ajustado: em `sinais.test.js`, o arquivo com sinal agora é carregado por um teste, porque sem isso o cruzamento já o elevaria a suspeita.
- Rodei a CLI à mão (`verificar --sem-base`) em `correto`, `go-correto`, `python-unittest` e `monorepo-aprovado`: os quatro aprovados, 0 achados (no Go, `go build` e `go vet` ok). Nos oito exemplos novos o resultado foi o esperado: seis inconclusivos ou bloqueado pelo defeito proposital, `documentacao-divergente` aprovado com duas observações e `verificacoes-ok` aprovado sem achado.
- `verificar . --sem-prova` na raiz do repositório: inconclusivo (saída 2, por causa do `--sem-prova` e de 3 testes ignorados), 0 suspeitas e 1 observação: `scripts/readme-gif/gerar_gif.py:25` importa `PIL` (instalado como `pillow`) e nenhum manifesto declara a dependência. A observação é verdadeira: o script de manutenção não tem manifesto.
- `--consultar-registro` visto à mão com rede real: o pacote inventado do exemplo `dependencia-nao-declarada` deu 404 e a suspeita `pacote-inexistente-no-registro`.
- `markdownlint-cli2 "**/*.md"`: 0 problemas. Conferi com um script que os arquivos alterados não têm travessão, emoji, CR, BOM, caminho local nem IP.

### Não verificado

- Podman, Linux nativo e macOS. As imagens de Python e Go em contêiner (o teste de contêiner usa Node.js).
- `lychee` e `gitleaks` (a CI os roda).
- Projetos reais de terceiros: só a raiz deste repositório e os exemplos. Falsos positivos em outros projetos, principalmente na resolução de imports com `tsconfig` e `exports` complexos, podem existir.
- Que os testes gerados por uma IA de verdade sirvam para algo: só rodei um gerador falso em Node.js. Um arquivo gerado sem teste algum conta como um teste para o `node --test` e passa.
- Alucinação de método ou parâmetro de pacote: não existe; só pacote e import.
- Que um critério escrito pelo agente seja bom: o motor só aponta o removido ou afrouxado em relação à base.

### Próximo passo

Usar o `verificar` com `criterios` e `--consultar-registro` num projeto real e ver o ruído do `documentacao` e do `dado-fixado`.

## 2026-12-03: foco na alteração

### O que mudou

- O `verificar` escolhe a base git sozinho quando não há `--base` nem `--sem-base`. Ordem: linha de base do `iniciar`; `HEAD`, se a árvore tem mudanças não commitadas; merge-base com a branch padrão (`origin/HEAD`, senão `main`, senão `master`), se a branch atual não é a padrão e tem commits à frente; senão nenhuma. Decidi que a mesma base serve à comparação de enfraquecimento e ao foco dos defeitos, e que a linha de base do `iniciar` continua vencendo as regras automáticas, então a trava não mudou. Os arquivos que o próprio `iniciar` grava não contam como árvore suja nem como alteração a provar, senão rodar o `iniciar` já deixaria o `verificar` sem o que provar. O relatório traz `baseEscolhida` (ref, commit, regra, explicação e, sem base, o motivo), uma linha `Base:` no texto e uma seção no Markdown. Só lê o repositório: sem `fetch`, sem escrita (um teste confere referências e `status` antes e depois).
- Os defeitos caem só nas linhas adicionadas ou modificadas (`git diff -U0` da base para a árvore de trabalho, mais arquivos novos não rastreados e não ignorados, que passam a fazer parte da alteração). Vale por unidade de monorepo (cada unidade só com as linhas dela) e com `--isolamento conteiner`. A regra de escopo `arquivos-alterados` virou `linhas-alteradas`.
- Sem prova possível, inconclusivo e nunca aprovado: alteração com linha de código sem nenhum ponto de mutação (`alteracao-sem-pontos`) e alteração sem código-fonte, como só documentação, comentário ou pontuação (`sem-codigo-alterado`). Escolhi inconclusivo para a alteração só de documentação, em vez de aprovar por "nada a provar". Se só testes mudaram, ou nada mudou, vale a amostra do projeto, como antes, com a observação no relatório.
- `--projeto-inteiro`: com base, faz também a avaliação do projeto inteiro por amostra, em campo (`projetoInteiro`) e seção próprios. A decisão principal e o código de saída seguem a alteração.

### Verificado

- Testes novos em `motor/testes/foco.test.js`, com repositórios git temporários e commits: alteração bem testada (aprovado), teste fraco na linha nova (inconclusivo, apontando a linha), só documentação, só comentário, linha sem ponto de mutação, só testes, branch de recurso com merge-base, árvore suja com base HEAD (arquivo novo não rastreado e linha modificada), `--sem-base`, `--base` explícito, branch padrão com árvore limpa, fora do git, linha de base vencendo as regras, `master` e `origin/HEAD`, intervalos de linhas do diff, monorepo por unidade e `--projeto-inteiro`. Os que usam contêiner (modo único e por unidade) rodaram de verdade, com o Docker Desktop e a imagem do Node.js já baixada.
- Para confirmar que os testes pegam o defeito, troquei temporariamente o filtro por linhas por "todas as linhas": quatro dos testes falharam, e restaurei o código.
- `npm test` no Windows 11 com Node 24: 314 testes, 0 falhas, 0 pulados (29 novos em `foco.test.js`, mais os existentes; um teste de `unidades.test.js` foi ajustado ao nome novo da regra).
- `node motor/bin/contraprova.js verificar . --sem-prova` na raiz do repositório: inconclusivo (saída 2), como esperado sem a prova; com a árvore suja, a base escolhida foi o `HEAD`, e o relatório disse isso e como trocar. `markdownlint-cli2 "**/*.md"`: 0 problemas. Busca de travessão e emoji nos arquivos alterados: nada.

### Não verificado

- Repositórios reais de terceiros e clones com `origin/HEAD` de verdade (o teste monta `origin/HEAD` à mão, sem rede).
- Podman, Linux nativo e macOS; Go e Python com o foco por linha (o filtro é independente do adaptador e o teste de unidades usa Node.js).
- Árvore suja numa branch de recurso: a base é só o `HEAD`, então o que já foi commitado na branch não entra na alteração. É a regra pedida; use `--base` para cobrir a branch toda.
- Mudança de comportamento numa linha sem nenhum operador que o motor saiba trocar: não é medida (o defeito muda sempre uma linha só).
- Estilo, links e segredos da CI (`lychee`, `gitleaks`): não rodei o `lychee` nem o `gitleaks` localmente.

### Próximo passo

Usar o `verificar` sem opções numa branch de recurso de um projeto real e ver se a escolha automática e o inconclusivo por "sem código para provar" atrapalham.

## 2026-12-03: isolamento da execução em contêiner

### O que mudou

- Nova opção `--isolamento <nenhum|conteiner>` (e a chave `isolamento` do `contraprova.json`), com `--motor-de-conteiner <docker|podman>` e `--imagem <referência>` (chave `imagemDeConteiner`). `nenhum` continua o padrão e não é isolamento; o relatório diz isso.
- No modo `conteiner` cada execução (testes principais, base da prova, sentinela, cada defeito, base final, cada unidade de monorepo) roda num contêiner sobre uma cópia temporária: sem a pasta original, `--network=none`, `--cap-drop=ALL`, `no-new-privileges`, raiz somente leitura com `/tmp` em memória, usuário que não é root quando dá, 2 GiB de memória, 2 CPUs, 1024 processos e só o ambiente já filtrado, sem as variáveis que descrevem a máquina. A execução principal, que antes rodava na pasta original, passa a rodar numa cópia. `node_modules` e `vendor` vão na cópia, porque sem rede não há como instalar; `.venv` não vai.
- Cada adaptador (Node.js, Python, Go) traz a imagem oficial padrão fixada por digest, lida no Docker Hub em 2026-12-03. Escolhi usar a imagem pelo id inspecionado, e o relatório registra referência, id e digest.
- Decisão de projeto: o motor nunca baixa imagem e nunca cai para "sem isolamento". Sem motor, motor parado, imagem ausente ou ecossistema sem imagem padrão, o resultado é inconclusivo, com o motivo e o `pull` a rodar. Tempo esgotado remove o contêiner pelo nome, e os códigos 125 (motor) e 137 (limite de memória) viram erro de execução, não "teste falhou".
- O relatório ganhou a seção "Isolamento" (JSON `isolamento`) com motor, imagem, argumentos, limites, o que foi copiado e uma tabela do que protege e do que não protege, com a medição de cada linha. Desligar o isolamento no `contraprova.json` em relação à base, ou trocar a imagem, é suspeita no `comparar`.
- Correção pequena: o texto do escopo da decisão podia terminar com dois pontos finais ("...a amostra vale para o projeto todo.."). Cobri com um teste que falha sem a correção.

### Verificado

- `npm test` no Windows 11 com Node 24: 285 testes, 0 falhas, 0 pulados (o Docker Desktop 29.9.3 estava rodando e as imagens do Node.js e do Python baixadas, então os testes do contêiner rodaram de verdade).
- A sonda (`motor/exemplos/isolamento-sonda`, rodada por `motor/testes/isolamento.test.js`): no modo `nenhum` ela lê o arquivo fora da pasta, conecta ao servidor da máquina e grava na pasta original; no modo `conteiner` não consegue nenhuma das três, a pasta original fica com o mesmo hash e o servidor não recebe conexão. A variável não declarada não chega em nenhum dos dois modos (o filtro do ambiente), e com `--herdar-ambiente` chega nos dois. Um controle com a rede padrão do contêiner alcança o servidor. Troquei `--network=none` por `--network=bridge` à mão e o teste do contêiner falhou, depois restaurei.
- `verificar` sobre o exemplo `correto` no contêiner: aprovado (saída 0), com base, sentinela, defeitos e base final dentro do contêiner e nenhum contêiner sobrando em `docker ps -a`. Monorepo com Node.js e Python: cada unidade usa a imagem dela e o resultado é aprovado. Tempo esgotado remove o contêiner.
- `node motor/bin/contraprova.js verificar . --sem-prova`: inconclusivo (saída 2), como esperado sem a prova. `markdownlint-cli2 "**/*.md"`: 0 problemas.

### Não verificado

- Podman, Linux nativo e macOS: não testei. O passo de CI que baixa a imagem do Node.js no Ubuntu foi escrito, mas só a CI de verdade diz se os testes do contêiner passam lá (o usuário do contêiner no Linux usa o uid do sistema, e a montagem em hosts com SELinux pode precisar de ajuste).
- As imagens de Python e Go foram usadas só na máquina local (o Python num monorepo; o Go não rodou em teste nenhum).
- Processos da máquina, limites de CPU e de memória e a fuga do contêiner: dito na tabela do relatório como não medido por teste.
- O isolamento da internet em si (a sonda mede o servidor da máquina, não um host externo).
- Contêiner não é máquina virtual: o kernel é compartilhado. O isolamento reduz o risco e não é garantia.

### Próximo passo

Rodar o modo contêiner num projeto real e ver quais suítes precisam de rede ou de dependências que não estão na cópia. Depois, avaliar uma máquina virtual como modo mais forte.

## 2026-12-03: trava de testes no `iniciar`

### O que mudou

- O `iniciar` passa a gravar, em repositório git, a linha de base local `refs/contraprova/base` (o HEAD, com reflog; sem commit, sem push, sem tag). Se há mudança não commitada em teste ou no `contraprova.json`, ele avisa e não grava, porque uma base gravada ali não representaria testes revisados. Se a referência já existe, ela fica onde está.
- O `verificar` sem `--base` usa essa referência sozinho. O relatório diz a base, o commit, a data do reflog, por que foi usada e como trocar; `--base` vence e `--sem-base` desliga. Referência que não é ancestral do HEAD, movida por algo que não é o `iniciar` nem o `aceitar`, ou divergente do registro em `.contraprova/trava.json`, vira suspeita e a decisão fica inconclusiva.
- Com `--skill-claude`, o `iniciar` mescla `.claude/settings.json` com `Edit` em deny para cada teste existente, o `contraprova.json`, `.contraprova/` e o próprio settings, e com `Bash` e `PowerShell` em deny contra o `aceitar` e contra mexer na referência. As regras gravadas ficam em `.contraprova/trava.json`. Escolhi `Edit` e não `Write` porque a documentação do Claude Code diz que regra `Write(caminho)` não casa com nada e que `Edit` vale para todas as ferramentas de edição.
- O `iniciar` acrescenta ao `AGENTS.md` um bloco curto entre marcadores e garante que o `CLAUDE.md` importe o `AGENTS.md`. Em `CLAUDE.md` existente acrescento só a linha `@AGENTS.md`, e não uma cópia, para manter uma fonte única das regras.
- Novo comando `aceitar`, passo da pessoa: mostra o diff dos testes, confirma e move a referência. Recusa sem terminal interativo, a menos que se passe `--sim`.
- Skill atualizada (de "protótipo experimental" para alpha consultivo, com a seção "Escrever testes sem afrouxar") e guia novo em `docs/guias/testes-escritos-por-agente.md`.

### Verificado

- Testes novos em `motor/testes/trava.test.js` (linha de base, mescla de settings, idempotência, JSON inválido, árvore suja, instruções, `verificar` sem `--base`, referência suspeita, `aceitar`).
- A sintaxe das regras (`/caminho` relativo ao projeto, gitignore, `Edit` cobre as ferramentas de edição, Bash não é fronteira de segurança) foi conferida na documentação oficial, lida em 2026-12-03: <https://code.claude.com/docs/en/permissions>.

### Não verificado

- O bloqueio de fato pelo Claude Code: os testes do repositório conferem o conteúdo gravado em `.claude/settings.json`, não rodei uma sessão do Claude Code tentando editar um teste travado.
- Outras ferramentas (Codex, Cursor, Copilot): a instrução vai no `AGENTS.md` conforme a matriz de compatibilidade, e não testei nenhuma delas.
- Nenhuma dessas camadas impede quem controla a máquina. A regra de Bash é contornável. A proteção real depende de uma verificação fora do alcance do agente, que não existe.

### Próximo passo

Usar o fluxo num projeto real e ver o que atrapalha.

## 2026-12-03: execução separada por unidade de monorepo e por ecossistema

### O que mudou

- Sem `--comando` nem `comandoDeTeste` no `contraprova.json`, um projeto com unidades de monorepo ou com mais de um ecossistema com código na raiz passa a executar cada unidade separadamente: a suíte dela, com o adaptador do ecossistema dela, no diretório dela, e a prova de eficácia dela (cópia, base, sentinela, defeitos e base final próprias). Antes só rodava um comando, na raiz, e as unidades eram apenas listadas.
- Regra do orçamento de defeitos, a mais simples e rigorosa que encontrei: `--mutantes` (padrão 10) vale por unidade, sem dividir um total. Toda unidade com pontos de mutação recebe defeitos, e o total pode passar do padrão. Dividir um orçamento fixo entre N unidades deixaria cada uma com menos que o padrão, e eu teria de decidir se isso é redução de critério. Por unidade, a regra de antes continua valendo sem exceção: menos que o padrão (pela linha de comando ou pelo arquivo) é critério reduzido, declarado em cada unidade, e nunca aprova.
- Decisão agregada: qualquer unidade bloqueada bloqueia, senão qualquer unidade inconclusiva deixa inconclusivo, e só aprova se todas as unidades com código forem aprovadas. Cada unidade é decidida pela mesma função de antes, então sentinela, `--sem-prova`, falha de ambiente e sobrevivente valem igual. A comparação com `--base` é global e entra uma vez. Unidade sem código-fonte próprio é ignorada e declarada, e sem nenhuma unidade com código o resultado é inconclusivo. A política subiu para a versão 3.
- Cada arquivo pertence a uma só unidade (a mais profunda que o contém), então a raiz não recebe defeitos dos arquivos das subpastas. Com `--base`, os defeitos de cada unidade caem nos arquivos alterados dela.
- `contraprova.json` ganhou a chave opcional `unidades` (caminho para `{ comandoDeTeste, ecossistema }`), validada como as outras (chave desconhecida, caminho inválido ou combinar com `comandoDeTeste` é erro). Caminho que não é unidade do projeto ou ecossistema ambíguo é erro de uso. Mudar o comando de uma unidade em relação à base é suspeita. O `iniciar` num monorepo grava `comandoDeTeste: null`, porque um comando único na raiz desligaria a execução por unidade.
- Relatório: `modoDeExecucao`, `unidades` (JSON, com a prova e a decisão de cada uma) e a seção "Unidades de execução" (Markdown). Com comando único, o relatório diz que as unidades não foram executadas separadamente e por quê. Projeto de uma unidade só (a raiz) segue o caminho de antes, e os testes dele não mudaram de asserção.
- Exemplos: novos `monorepo-aprovado`, `monorepo-teste-fraco` (Node bom, Python com teste sem asserção) e `monorepo-teste-falhando`. Dois mudaram de resultado por causa da regra nova: `multi-node-python` passou de inconclusivo para aprovado, porque o Python agora é executado (o exemplo ganhou um `contraprova.json` com `python -m unittest` para não depender do pytest), e `monorepo-simples` segue inconclusivo, mas agora porque a unidade Python tem código sem nenhum teste, não porque a raiz não tem comando. O comportamento antigo do `multi-node-python` continua coberto por um teste com `--comando "npm test"`.
- ROADMAP: marquei o item 1 inteiro e os três primeiros do 2, que entraram no PR 10 (cobertos pelos testes de regressão em `motor/testes/`) e seguiam desmarcados, e o item de execução por unidade. Tirei de `docs/produto.md` o parágrafo que dizia que o PR 10 não estava mesclado.

### Verificado

- Em 2026-12-03, no Windows 11 com Node 24, Python 3.12 com pytest e Go 1.27: `npm test` com 230 testes e 0 falhas (eram 202 antes desta etapa; 26 novos em `motor/testes/unidades.test.js`, que rodam o CLI de verdade contra os exemplos e contra projetos temporários, e 2 reescritos (viraram 4) mais 1 ajustado em `ecossistemas.test.js`).
- Exemplos rodados: `monorepo-aprovado` aprovado (saída 0), `multi-node-python` aprovado (0), `monorepo-teste-fraco` inconclusivo (2, apontando `servicos/util`), `monorepo-simples` inconclusivo (2), `monorepo-teste-falhando` bloqueado (1, com as outras duas unidades ainda executadas).
- Troquei de propósito uma condição da agregação e dois testes de agregação falharam; restaurei o código e voltaram a passar.
- `node motor/bin/contraprova.js verificar . --sem-prova` no próprio repositório: inconclusivo (saída 2), como esperado sem a prova. O repositório tem uma unidade só (a raiz) e seguiu o caminho de comando único.
- `npx --yes markdownlint-cli2 "**/*.md"`: 0 problemas. Busca por travessão (U+2014) e emoji nos arquivos alterados: nada novo.

### Não verificado

- CI do GitHub (Ubuntu, Node 22), macOS e monorepos de terceiros: só rodei exemplos e projetos temporários no Windows.
- A checagem de links (`lychee` não está instalada nesta máquina), o estilo e a varredura de segredos pela CI, e a prova de eficácia completa do próprio repositório (lenta; rodei só `--sem-prova`).
- Tempo e disco em monorepos grandes: a prova copia o projeto inteiro uma vez por unidade.

### Correção posterior: ecossistema só reconhecido pelo nome não pode sumir

- Furo achado em revisão: um `nativo/Cargo.toml` com `nativo/src/main.rs` dentro do `monorepo-aprovado` dava aprovado (saída 0), e a unidade nem aparecia no escopo. Pela regra que já valia (ecossistema reconhecido com código-fonte e sem testes executados não aprova), tinha de ser inconclusivo.
- Agora, no modo por unidade, o marcador de um ecossistema sem adaptador (raiz e até 3 níveis) com arquivos de código dele vira uma unidade de execução sem adaptador. Sem comando em `unidades`, ela é inconclusiva, citada em `motivos`, `naoVerificado` e `unidades`, com a dica de declarar `unidades` com `comandoDeTeste` (adaptador genérico, que também nunca aprova). Com comando, roda e bloqueia se falhar. Só o marcador sem código é ignorado e declarado. Um projeto só com Rust numa subpasta também entra no modo por unidade.
- Escrevi os 6 testes de regressão antes (`motor/testes/unidades.test.js`) e confirmei que os 6 falhavam no código antigo (o primeiro com saída 0, aprovado); depois da correção passam.
- Também conferi o caso de pasta com marcador de adaptador e sem código dele, mas com código de outra linguagem: com marcador da outra linguagem (por exemplo `package.json` e `Cargo.toml` na mesma pasta), cada ecossistema é uma unidade e o Rust não some. Código de uma linguagem sem nenhum marcador dela (por exemplo `.rs` sem `Cargo.toml`) continua fora do reconhecimento, como antes.

### Limites e pontos em aberto

- A unidade é achada pelo marcador (`package.json`, `pyproject.toml`, `go.mod`; para os ecossistemas sem adaptador, o arquivo marcador de cada um). Dependências entre unidades não são lidas: uma unidade que testa outra enxerga só o que o comando dela alcança. Uma raiz que roda os testes das subpastas (`npm test --workspaces`) é executada além de cada subpasta.
- Um erro do npm antes de qualquer teste (por exemplo, dois workspaces com o mesmo nome) cai hoje como bloqueado, porque não casa com os padrões de falha de ambiente. Já era assim com comando único, e não mexi nisso.

## 2026-11-28: nova metodologia e nova direção

### O que mudou

- Metodologia de mantenedor único (ADR 0010): sem períodos de espera, consulta pública nem aprovação comunitária. A decisão do mantenedor basta, RFC é opcional e ADR fica para decisão relevante e difícil de reverter. O rigor técnico não muda: `main` protegida, PR com checks verdes, nada inventado, separação entre verificado e não verificado.
- Direção do produto (ADR 0011): o Contraprova é uma CLI independente de agentes, e a CLI é o produto principal. Skill, MCP, hooks e integrações complementam. A RFC 0001 foi aceita com mudança: a tese de camadas e os três níveis de autoridade ficam, e a ordem passa a ser CLI utilizável primeiro. Os PA-01 a PA-08, PA-13 a PA-15 foram decididos.
- Licença MIT definitiva (ADR 0012), sem revisão pendente. O DCO segue como no ADR 0008.
- A documentação foi consolidada em torno de `docs/produto.md`. README, ROADMAP (agora por entregas da CLI), CHANGELOG e o mapa de `docs/` foram reescritos. O texto de especificação segue valendo como detalhamento técnico.

### Estado real

- Existe e funciona, em versão 0.0.1 alpha: a CLI em `motor/` com `iniciar` (`init`), `investigar`, `verificar` (`check`), `provar`, `esteira` e `comparar`, o `contraprova.json` por projeto, os sinais textuais de implementação incompleta, e a skill em `skills/contraprova/`. Nível consultivo local, sem pacote no npm, Node.js 22 ou mais novo, sem dependências.
- Não existe: geração de testes independentes, detecção de alucinação, de dados fixados e de inconsistência entre documentação e código, auditoria de mocks, exceção autorizada, isolamento, modo protegido, MCP e hooks.

### Verificado

- Em 2026-11-27, no Windows 11 com Node 24: `npm test` com 77 testes e 0 falhas. A CI do PR 7 ficou verde em Ubuntu e Windows com Node 22 e 24.
- Em 2026-11-28: `npx --yes github:Efer-Eder/contraprova verificar . --mutantes 3` a partir da `main`, fora do repositório, deu inconclusivo em `teste-fraco` (saída 2) e aprovado em `correto` (saída 0).
- A documentação desta rodada passou por lint de Markdown e por busca de travessão e emoji, rodados localmente (veja o PR).

### Não verificado

- A CLI em projetos reais de terceiros, em macOS, e em Python além de um exemplo com `unittest`.
- A busca do nome em bases de marcas e de domínios segue pendente.
- A eficácia dos testes do próprio motor sobre o repositório inteiro (a prova completa é lenta e não foi rodada nesta rodada).

### Próximo passo

Fechar o 0.1 utilizável (veja o [ROADMAP.md](ROADMAP.md)): corrigir o que o uso em projetos reais mostrar, relatório mais claro e publicação no npm.

## 2026-11-28: investigação da regra de decisão

Antes de seguir para novas funcionalidades, rodei o motor de verdade em 18 cenários, sem alterar nenhum projeto analisado. Confirmei estes furos:

- aprovação com 1 de 4 defeitos introduzidos detectados;
- defeito que trava por tempo esgotado contado como detectado;
- erro de compilação ou de importação do mutante contado como detectado;
- `--sem-prova` aprovando um projeto com bug;
- `contraprova.json` permitindo baixar o número de mutantes para 1 e ainda aprovar;
- falha de ambiente (dependência ausente) virando "bloqueado";
- a execução herdando todo o ambiente do usuário e copiando `.env` para a cópia temporária;
- pastas de build como `.next` não ignoradas;
- sinais de "mock" e "placeholder" muito ruidosos;
- inventário e mutação só para JS/TS e Python, com código específico de linguagem espalhado no núcleo.

Decisão do mantenedor: corrigir a integridade da decisão e a segurança básica da execução antes de qualquer funcionalidade nova, e reordenar o [ROADMAP.md](ROADMAP.md). A correção está em andamento no PR 10, que não será mesclado antes disso. Nada disso está corrigido ainda: até a correção entrar, um "aprovado" do motor não deve ser tomado como confiável.

Não verificado: a correção em si (ainda não existe) e se há outros furos além dos 18 cenários.

## Histórico resumido

- **2026-11-28:** página pública atualizada para descrever o protótipo, com a seção "Experimente o protótipo". `motor/README.md` ajustado após o teste do `npx` a partir da `main`.
- **2026-11-27, protótipo (PR 7):** protótipo executável do motor mesclado na `main` com os checks verdes (ADR 0009, que substituiu o ADR 0005). Comandos `investigar`, `verificar`, `provar`, `esteira` e `comparar`, workflow `motor.yml` em Ubuntu e Windows, Node 22 e 24.
- **2026-11-27, escopo do DCO (PR 4):** o DCO é exigido das contribuições externas, não dos commits do mantenedor (ADR 0008).
- **2026-11-27, página pública (PRs 2 e 3):** página estática publicada em `https://efer.online/projeto/contraprova/`, com scripts de publicação em `deploy/` e links nos READMEs.
- **2026-11-27, repositório público:** criado em `github.com/Efer-Eder/contraprova`, com ruleset "Proteger main" (PR obrigatório e os 5 checks: `markdownlint`, `links`, `estilo`, `adaptadores`, `gitleaks`), relato privado de vulnerabilidades, Discussions e rótulos. Três URLs foram excluídas da verificação de links em `lychee.toml` por 504 persistente só na CI, e não se verificou depois se continuam no ar.
- **2026-11-27, base do repositório:** manifesto, especificação, ADRs 0000 a 0007, política de IA, governança, instruções para agentes (`AGENTS.md` como fonte única), nome Contraprova no lugar de VibeGuard (ADR 0004). Código de conduta: Contributor Covenant 2.1 em pt-BR, baixado em 2026-11-27.
