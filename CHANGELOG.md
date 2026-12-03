# Changelog

Todas as mudanças relevantes deste projeto serão documentadas aqui.

O formato segue o [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e o
projeto adota o [Versionamento Semântico](https://semver.org/lang/pt-BR/)
(`0.y.z` enquanto a fase for inicial).

## [Unreleased]

### Adicionado

- Isolamento por contêiner: `--isolamento <nenhum|conteiner>` (e a chave `isolamento` do `contraprova.json`), com `--motor-de-conteiner <docker|podman>` e `--imagem <referência>` (chave `imagemDeConteiner`). No modo `conteiner`, cada execução (principal, base da prova, sentinela, defeitos, base final e unidades) roda num contêiner sobre uma cópia temporária, sem montar a pasta original, com `--network=none`, `--cap-drop=ALL`, `no-new-privileges`, sistema de arquivos somente leitura com `/tmp` em memória, usuário que não é root quando possível, 2 GiB de memória, 2 CPUs e 1024 processos, e só o ambiente já filtrado (sem `PATH`, `HOME` e semelhantes da máquina). Cada ecossistema tem uma imagem oficial padrão fixada por digest (Node.js, Python e Go). O motor nunca baixa imagem e nunca cai para "sem isolamento": sem motor, sem resposta, sem a imagem ou sem imagem padrão para o ecossistema o resultado é inconclusivo, com o motivo e o `docker pull` a rodar. O relatório ganha a seção "Isolamento" (JSON `isolamento`): modo, motor e versão, imagem com id e digest, argumentos, limites, o que foi copiado e uma tabela do que protege e do que não protege, com a medição de cada linha. Sem o modo, o relatório diz que nada é isolado. Exemplo `isolamento-sonda` e `motor/testes/isolamento.test.js`: no modo `nenhum` a sonda lê um arquivo fora da pasta, conecta a um servidor local, grava na pasta original; no modo `conteiner` não consegue nenhuma das três (testes do contêiner rodam só onde o Docker responde e a imagem existe, senão ficam como skip com o motivo). A CI do Ubuntu baixa a imagem do Node.js fixada por digest antes dos testes. Mudar `isolamento` de `conteiner` para outro valor ou trocar a imagem em relação à base é suspeita no `comparar`. Contêiner não é máquina virtual: o relatório e a documentação dizem isso.

- Trava de testes no `iniciar`: num repositório git grava a linha de base local `refs/contraprova/base` (sem commit, push nem tag; não grava com mudança não commitada em teste ou no `contraprova.json`; nunca a move sozinho), e o `verificar` sem `--base` a usa automaticamente, dizendo no relatório a base, o commit, a data do reflog e como trocar (`--base` vence, `--sem-base` desliga). Referência que não é ancestral do HEAD, movida fora do `iniciar` e do `aceitar` ou divergente de `.contraprova/trava.json` é suspeita. Com `--skill-claude`, cria ou mescla `.claude/settings.json` com `permissions.deny` (`Edit` nos testes existentes, no `contraprova.json`, em `.contraprova/` e no próprio settings; `Bash` e `PowerShell` contra o `aceitar` e contra mexer na referência). O `iniciar` acrescenta ao `AGENTS.md` um bloco entre marcadores e garante que o `CLAUDE.md` importe o `AGENTS.md` (`--sem-instrucoes` desliga). Novo comando `aceitar`, passo da pessoa (confirmação interativa ou `--sim`; recusa sem terminal), que move a linha de base e atualiza as regras. Guia `docs/guias/testes-escritos-por-agente.md`; skill atualizada. Consultivo: regra de Bash é contornável e só o Claude Code tem regras de permissão.
- GIF de demonstração no topo dos READMEs (`docs/assets/demo-pt.gif` e `demo-en.gif`), com a saída real da CLI num projeto de testes fracos (inconclusivo) e depois com asserções de verdade (aprovado). Gerado por `scripts/readme-gif/gerar_gif.py` (Pillow e ffmpeg, só para manutenção; a CLI segue sem dependências).
- Arquitetura de adaptadores por ecossistema (`motor/src/ecossistemas/`): interface documentada, mascarador genérico de comentários e textos guiado pelo léxico de cada adaptador, registro e teste de contrato. Node.js e Python foram migrados sem mudar o comportamento, e entra o adaptador Go (`go test -v ./...`, inventário, trocas de operadores validadas, validação de sintaxe com `gofmt`, sinais de implementação incompleta). Incluir um ecossistema novo passa a ser criar um arquivo e registrá-lo.
- Adaptador genérico: com `--comando` num ecossistema sem adaptador, o motor executa o comando e usa o código de saída. Testes que falham bloqueiam; testes que passam dão inconclusivo, porque não há como medir a eficácia (nunca aprovado). Ecossistemas como Rust, Java, .NET, PHP, Ruby, Dart, Swift, Elixir, Scala e C/C++ são reconhecidos só pelo nome do arquivo marcador.
- Vários ecossistemas na mesma raiz e descoberta de unidades de monorepo (`workspaces`, `pnpm-workspace.yaml`, `go.work` e subpastas com `package.json`, `pyproject.toml` ou `go.mod` próprios): o relatório lista as unidades e diz quais ecossistemas reconhecidos não tiveram os testes executados. Se um deles tem código-fonte e há um comando único (`--comando` ou `comandoDeTeste`), a decisão não aprova (inconclusivo, por falta de evidência sobre esse código).
- Execução separada por unidade de monorepo e por ecossistema: sem `--comando` nem `comandoDeTeste`, `verificar` e `provar` executam a suíte de cada unidade com código (cada subpasta com `package.json`, `pyproject.toml` ou `go.mod` e cada ecossistema reconhecido na raiz) com o adaptador dela e no diretório dela, e fazem a prova de eficácia de cada uma, com o orçamento de defeitos (`--mutantes`, padrão 10) valendo por unidade. A decisão agrega: qualquer unidade bloqueada bloqueia, qualquer inconclusiva deixa inconclusivo, e só aprova se todas as unidades com código forem aprovadas; unidade sem código-fonte é ignorada e declarada. O relatório ganha `modoDeExecucao`, `unidades` (JSON) e a seção "Unidades de execução" (Markdown). `--comando` segue valendo como comando único na raiz, e o relatório diz que as unidades não foram executadas separadamente. Projeto de uma unidade só não muda.
- Na execução por unidade, ecossistema reconhecido só pelo nome (Rust, Java, .NET, PHP, Ruby, Dart, Swift, Elixir, Scala, C/C++) com código-fonte, na raiz ou em subpasta, vira unidade sem adaptador: sem comando em `unidades`, é inconclusiva e citada no relatório (não é mais ignorada em silêncio); com comando, roda pelo adaptador genérico e nunca aprova.
- Chave opcional `unidades` no `contraprova.json` (caminho da unidade para `{ "comandoDeTeste", "ecossistema" }`), validada como as outras chaves; mudar o comando de uma unidade em relação à base é suspeita. Política de decisão passa à versão 3.
- Exemplos `monorepo-aprovado`, `monorepo-teste-fraco` e `monorepo-teste-falhando`. O exemplo `multi-node-python` passa a ser aprovado (os dois ecossistemas são executados), e o `monorepo-simples` segue inconclusivo, agora porque a unidade Python tem código sem nenhum teste.
- Validação barata de sintaxe do defeito introduzido (`node --check`, compilação do Python sem gravar nada, `gofmt -e -l`): o defeito que nem compila é inválido sem rodar a suíte. Contagem de testes executados também para pytest, unittest, Go, jest e vitest, e o Python do `.venv` ou `venv` do projeto é usado no comando padrão.
- Exemplos `go-correto`, `go-teste-fraco`, `multi-node-python`, `monorepo-simples` e `rust-desconhecido`, e o Go instalado nos testes da CI (`actions/setup-go` fixado por SHA).
- Comando `iniciar` (sinônimo `init`): investiga o projeto sem executar nada dele, grava `contraprova.json` (esquema 1: comando de teste, tempo limite e mutantes) e, com `--com-skill` ou `--skill-claude`, copia a skill para o projeto. `check` passa a ser sinônimo de `verificar`.
- `verificar` e `provar` leem o `contraprova.json` (a linha de comando tem prioridade). Arquivo inválido é erro de uso (saída 3), nunca é ignorado. O relatório registra a origem de cada valor e o sha256 do arquivo, e avisa que ele não é política protegida.
- `comparar --base` trata como suspeita o enfraquecimento do `contraprova.json` (arquivo removido, comando trocado, menos mutantes, tempo limite abaixo da metade).
- Sinais de implementação incompleta ou simulada no código que não é de teste (erro de "não implementado", funções vazias exportadas, corpo só com `pass`, TODO, placeholder, mock, stub), como hipótese e sem efeito na decisão.
- Metodologia de mantenedor único (ADR 0010): sem períodos de espera nem aprovação comunitária, RFC opcional e ADR só para decisões relevantes e difíceis de reverter. Substitui o ADR 0003 e retira o ciclo obrigatório de RFC.
- Definição do produto como CLI independente de agentes de IA, com integrações como complemento (ADR 0011, que substitui o ADR 0009), e `docs/produto.md` como fonte de verdade.
- RFC 0001 (formato do produto) aceita com mudança: a CLI é o produto principal e a ordem é CLI utilizável primeiro. PA-01 a PA-08 e PA-13 a PA-15 decididas.
- Licença MIT definitiva (ADR 0012), que substitui o ADR 0002 na parte da licença. O DCO segue no ADR 0008.
- Novos formulários de issue.
- ADR 0009: protótipo executável do motor em paralelo com a especificação, que substitui o ADR 0005 (documentação antes do código). O protótipo é experimental e consultivo, não fecha nenhuma pergunta em aberto, e a RFC 0001 segue seu ciclo. A revisão da licença continua pendente antes da primeira versão publicada.
- Protótipo experimental do motor (versão 0.0.1) em `motor/`, com a skill em `skills/contraprova/` e o `package.json` da raiz: programa de linha de comando em Node.js 22 ou mais novo, sem dependências e não publicado no npm. Comandos `investigar`, `verificar`, `provar`, `esteira` e `comparar`; decisões aprovado, bloqueado e inconclusivo (exceção autorizada não implementada); nível consultivo local, sem isolamento. Verificado em 2026-11-27 no Windows 11 com Node 24: `npm test` com 77 testes e 0 falhas, e o motor contra os exemplos deu `correto` aprovado, `teste-fraco` inconclusivo, `teste-falhando` bloqueado e `sem-testes` inconclusivo. Linux, macOS e projetos reais de terceiros não foram verificados.
- Workflow `.github/workflows/motor.yml` com os testes do motor em Ubuntu e Windows, Node 22 e 24. Ainda não rodou na CI do GitHub.
- Seção "Experimente o protótipo" nos dois READMEs e regras de contribuição para o protótipo em `CONTRIBUTING.md`.
- Escolhas provisórias do protótipo registradas em PA-02 e PA-05, sem fechar nenhuma das duas perguntas.
- ADR 0008 esclarecendo o escopo do DCO: o `Signed-off-by` é exigido das contribuições externas, e os commits do mantenedor não o levam.
- Manifesto do projeto em `docs/manifesto.md`, como fonte de verdade.
- Especificação em `docs/especificacao/`: princípios, capacidades, critérios de aceitação, estados de decisão, modelo de ameaças, fluxo de uso, não objetivos e glossário.
- Perguntas em aberto em `docs/perguntas-em-aberto.md`.
- Governança (`GOVERNANCE.md`), mantenedores (`MAINTAINERS.md`), código de conduta (Contributor Covenant 2.1), política de segurança e de suporte.
- Política de contribuições assistidas por IA (`AI_POLICY.md`).
- Guia de contribuição com DCO 1.1, Conventional Commits e fluxo por RFC e ADR.
- Instruções para agentes: `AGENTS.md`, `CLAUDE.md` e `docs/agentes/`.
- Compatibilidade com agentes de programação: adaptadores por referência (`.gemini/settings.json`, `.aider.conf.yml`, `.qwen/settings.json`), cópias geradas de `AGENTS.md` (`.github/copilot-instructions.md`, `.amazonq/rules/`, `.aiassistant/rules/`, `.continue/rules/`) com `scripts/sync-agent-adapters.sh`, job `adaptadores` na CI, skills em `.agents/skills/` e a matriz `docs/agentes/compatibilidade.md`.
- ADRs 0000 a 0007 em `docs/adr/` e modelo de RFC em `docs/rfcs/`.
- Pesquisa em `docs/pesquisa/` (boas práticas open source, nome e projetos semelhantes).
- Nome do projeto: Contraprova (ADR 0004), em substituição ao nome de trabalho VibeGuard.
- Automações de repositório em `.github/`: templates de issue e PR, lint de documentação, verificação de links, varredura de segredos, Scorecard, `CODEOWNERS` e `dependabot.yml`.
- Licença MIT (provisória), `README.md` e `README.en.md`, `ROADMAP.md` e `PROGRESS.md`.
- Configuração de repositório: `.gitignore`, `.gitattributes`, `.editorconfig`, `.markdownlint-cli2.jsonc` e `lychee.toml`.
- Página pública do projeto em `site/` (arquivo estático, sem build), com os scripts de publicação em `deploy/` e o guia `docs/publicar-pagina.md`. A página está no ar em `https://efer.online/projeto/contraprova/` e é citada nos READMEs.
- Repositório público no GitHub com proteção da `main`, relato privado de vulnerabilidades, Discussions e rótulos configurados.

### Corrigido

- O texto do escopo da decisão às vezes terminava com dois pontos finais ("...a amostra vale para o projeto todo..") quando a base não tinha pontos de mutação.

### Alterado

- A mensagem do `iniciar` para ecossistema não reconhecido passa a listar os adaptadores existentes (Node.js, Python e Go) e a citar o que foi reconhecido só pelo nome.
- Roadmap reordenado: a integridade da decisão (regra de aprovação) e a segurança básica da execução passam à frente de novas funcionalidades, seguidas da arquitetura de adaptadores por ecossistema. O endurecimento da decisão entrou no PR 10.
- Documentação consolidada em torno de `docs/produto.md`: `README.md`, `README.en.md`, `ROADMAP.md` (agora por entregas da CLI), `PROGRESS.md` e o mapa de `docs/README.md` reescritos, e a especificação ajustada para deixar de falar em fase de especificação e em RFC obrigatória.
- O projeto passa a se descrever como uma CLI em versão inicial (alpha), experimental e de nível consultivo local, e não mais como proposta em fase de especificação.
- Página pública (`site/index.html`) deixa de dizer que não há código, comando ou instalação: passa a dizer fase de especificação com um protótipo experimental do motor, consultivo, sem pacote publicado e não pronto. Nova seção "Experimente o protótipo" (requisito, comando `npx` com o aviso de que ele executa código do repositório na máquina de quem roda, o que faz e os limites).
- `AGENTS.md`, READMEs, `ROADMAP.md`, `CONTRIBUTING.md`, `SECURITY.md`, `SUPPORT.md`, `docs/` e o formulário de proposta deixam de dizer que não há código: passam a dizer especificação com protótipo experimental e consultivo (ADR 0009).
- ADR 0005 marcado como substituído pelo ADR 0009.

[Unreleased]: https://github.com/Efer-Eder/contraprova/commits/main
