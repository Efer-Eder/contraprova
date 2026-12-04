# Motor do Contraprova (alpha)

Motor alpha, experimental, de verificação do Contraprova. É um programa de linha de comando em Node.js, sem dependências, que executa os testes de um projeto de verdade, tenta provar que esses testes conseguem falhar e gera um relatório com a decisão.

**Nível de autoridade: consultivo local.** O motor recomenda, não impede. Não é proteção: quem controla a máquina ou o repositório pode ignorar o resultado. O modo protegido não existe nesta versão e nunca é afirmado.

## Como rodar

Requisito: Node.js 22 ou mais novo. Não há nada para instalar.

A partir de um clone do repositório:

```sh
node motor/bin/contraprova.js verificar <pasta-do-projeto>
node motor/bin/contraprova.js --ajuda
```

Via `npx`, direto do GitHub (não existe pacote no npm):

```sh
npx --yes github:Efer-Eder/contraprova verificar .
```

Verificado em 2026-11-28, no Windows 11 com Node 24, a partir da branch principal (antes das regras de integridade da decisão descritas abaixo) e numa pasta fora do repositório: `npx --yes github:Efer-Eder/contraprova verificar . --mutantes 3` deu inconclusivo (saída 2) em `motor/exemplos/teste-fraco` e aprovado (saída 0) em `motor/exemplos/correto`. Hoje `--mutantes` abaixo do padrão nunca aprova (veja "Decisões e códigos de saída"), e essa verificação do `npx` não foi repetida depois da mudança. O comando baixa o código do repositório do projeto e o executa na sua máquina.

## Comandos

| Comando | O que faz |
|---|---|
| `iniciar` (sinônimo `init`) | Faz a investigação estática, sem executar nada do projeto, mostra um resumo em linguagem simples e grava o `contraprova.json` na raiz. Num repositório git grava também a linha de base local e as instruções para agentes. Veja "Começando num projeto" e "Trava de testes". |
| `aceitar` | Passo da pessoa, não do agente: mostra o diff dos testes desde a linha de base e move `refs/contraprova/base` para o HEAD. Exige árvore limpa e terminal interativo (ou `--sim`). Veja "Trava de testes". |
| `investigar` | Lê o projeto sem executar nada dele. Mostra o ecossistema, o comando de teste, o inventário de testes, os testes ignorados, os arquivos de teste sem asserção reconhecível, os workflows e os sinais de implementação incompleta ou simulada. Tudo isso são observações estáticas, rotuladas como não executadas. |
| `verificar` (sinônimo `check`) | Faz `investigar`, executa o comando de teste, faz a prova de eficácia, audita a esteira e, com `--base`, compara com uma versão anterior. Emite a decisão. |
| `ciclo --agente "<cmd>"` | Roda `verificar`; se não aprovou, chama o seu agente com o relatório e verifica de novo, até aprovar ou parar. Veja "Ciclo automatizado". Exige repositório git. |
| `mcp [pasta]` | Servidor MCP local por stdio, com as ferramentas `investigar`, `verificar` e `relatorio`. Não aceita opções. Veja "Servidor MCP". |
| `provar` | Só a prova de eficácia. Não emite decisão. |
| `esteira` | Lê `.github/workflows` como texto e classifica cada achado em comprovado, suspeito, informativo, legítimo ou inconclusivo (com `--base`, diz se foi a alteração que o introduziu). Não emite decisão. |
| `comparar --base <ref>` | Procura enfraquecimento de testes com `git diff` entre `<ref>` e a árvore de trabalho. Não emite decisão. |

Opções: `--comando "<cmd>"`, `--tempo-limite <segundos>` (padrão 600), `--mutantes <n>` (padrão 10), `--sem-prova`, `--base <ref>`, `--herdar-ambiente`, `--isolamento <nenhum|conteiner>`, `--motor-de-conteiner <docker|podman>`, `--imagem <referência>` (as três últimas só em `verificar` e `provar`; veja "Isolamento por contêiner"), `--saida <pasta>`, `--json`, `--ajuda`, `--versao`. Só no `iniciar`: `--forcar`, `--com-skill`, `--skill-claude` e `--sem-instrucoes`. Só no `verificar`: `--sem-base`, `--projeto-inteiro`, `--gerador "<comando>"`, `--consultar-registro`, `--carregar-dependencias` e `--alegacao <arquivo>` (veja "Verificações independentes"). Só no `aceitar`: `--sim`. Só no `ciclo`: `--agente "<comando>"` (obrigatório), `--max-ciclos <n>` (padrão 3, máximo 10) e `--tempo-limite-agente <segundos>` (padrão 1800), além das opções do `verificar`.

Os nomes canônicos dos comandos são os em português. `init` e `check` são aceitos como sinônimos de `iniciar` e `verificar`, e o relatório sempre registra o nome canônico.

## Começando num projeto

```sh
node motor/bin/contraprova.js iniciar <pasta-do-projeto>
```

O `iniciar` não executa nada do projeto. Ele mostra o ecossistema, o comando de teste detectado e de onde veio, quantos arquivos de teste existem, quantos testes estão ignorados, quais arquivos de teste não têm asserção reconhecível, quantos workflows há e o que não foi reconhecido. Depois grava o `contraprova.json` na raiz do projeto e diz o próximo passo (`verificar`, ou `check`).

- Se já existe um `contraprova.json`, ele não é sobrescrito, a menos que você passe `--forcar`. Se o existente for inválido, o `iniciar` avisa e deixa o arquivo como está.
- Se nenhum comando de teste foi detectado, o arquivo é gravado com `"comandoDeTeste": null` e o resumo avisa. Informe o seu com `--comando "<cmd>"` (junto com `--forcar`, se o arquivo já existir) ou edite o arquivo.
- O `iniciar` só recomenda versionar o `contraprova.json` e colocar `.contraprova/` no `.gitignore`. Ele não edita o `.gitignore`.
- `--com-skill` copia `skills/contraprova/SKILL.md` do pacote para `.agents/skills/contraprova/SKILL.md` no projeto, para que os agentes do projeto saibam rodar o Contraprova. `--skill-claude` copia para `.claude/skills/contraprova/SKILL.md`. As duas podem ser combinadas. Um arquivo de skill existente e diferente não é sobrescrito sem `--forcar`.
- Por que dois destinos: o padrão aberto Agent Skills usa `.agents/skills/`, lido por Codex, Cursor, Copilot, Antigravity e Kilo Code. O Claude Code lê só `.claude/skills/` (veja `docs/agentes/compatibilidade.md`). Copiar nas duas pastas por padrão faria Cursor, Copilot e Kilo Code, que leem as duas, enxergarem a skill duplicada. Por isso o padrão é `.agents/skills/` e o Claude Code é um pedido explícito.

## Base e foco na alteração

Sem `--base` e sem `--sem-base`, o `verificar` escolhe a base git sozinho, e só lê o repositório (`rev-parse`, `status`, `diff`, `merge-base`): nunca faz `git fetch` nem altera nada. A ordem, que o relatório registra em `baseEscolhida` (`ref`, `commit`, `regra`, `explicacao`, e `motivo` quando não há base):

1. `--base <ref>` explícito (`regra: explicita`). Vence tudo.
2. A linha de base gravada pelo `iniciar`, `refs/contraprova/base`, se existir (`linha-de-base`). Vale mesmo com a árvore suja ou numa branch de recurso: ela já é ancestral do HEAD e cobre tudo o que veio depois. Os testes do `iniciar` e a trava continuam como antes: a mesma base serve à comparação de enfraquecimento e ao foco dos defeitos.
3. `HEAD`, se a árvore de trabalho tem mudanças não commitadas (`arvore-com-mudancas`): a alteração avaliada é só o que ainda não foi commitado. Os arquivos que o próprio `iniciar` grava e que ainda não estão rastreados (`contraprova.json`, `.contraprova/`, `AGENTS.md`, `CLAUDE.md`, `.claude/settings.json` e as skills) não contam como mudança. Se já estão rastreados, modificá-los ou removê-los conta como mudança (base HEAD, e a comparação acusa o enfraquecimento).
4. O merge-base com a branch padrão (`branch-de-recurso`), se a branch atual não é a padrão e tem commits à frente dela. A branch padrão é `origin/HEAD` se existir, senão `main`, senão `master` (a local primeiro, depois a de `origin`).
5. Nenhuma (`nenhuma`), com o motivo (por exemplo, na branch padrão com a árvore limpa, fora de um repositório git ou sem commit): vale o projeto inteiro por amostra.

`--sem-base` (`desligada`) desliga a escolha automática, mas `--base` ainda vence. Com base, em texto, JSON e Markdown, o relatório diz qual base, o commit, por que foi escolhida e como trocar (`--base <ref>` ou `--sem-base`).

**Defeitos só nas linhas alteradas.** Com base, os candidatos de mutação ficam restritos às linhas adicionadas ou modificadas, lidas de `git diff -U0` da base para a árvore de trabalho, mais os arquivos novos não rastreados e não ignorados (todas as linhas). O JSON da comparação traz `linhasAlteradas` (`{ caminho: [[ini, fim], ...] }` ou `"todas"`). Vale igual por unidade de monorepo (cada unidade recebe só as linhas alteradas dela) e no modo `--isolamento conteiner` (a seleção é feita antes e os defeitos são aplicados na cópia). Regras de escopo (`prova.escopo.regra`):

- `linhas-alteradas`: há pontos de mutação nas linhas alteradas. Cada arquivo alterado com ponto nelas precisa de um defeito válido, e arquivo com linha de código alterada e nenhum ponto de mutação deixa a decisão inconclusiva.
- `alteracao-sem-pontos`: a alteração mexeu em código-fonte, mas nenhuma linha alterada tem ponto de mutação. A prova não roda e a decisão é inconclusiva (falta de medição). A amostra do projeto inteiro não substitui a prova da alteração.
- `sem-codigo-alterado`: a alteração não tem código-fonte para provar (só documentação, configuração, comentário, importação ou pontuação). Decisão inconclusiva, com a frase de que nenhuma prova de eficácia foi feita para a alteração (`escopo.tipo: alteracao-sem-prova`). Escolhi inconclusivo, e não aprovado, para nunca aprovar por falta de medição.
- Sem alteração (nenhum arquivo mudou), ou só testes alterados: vale a amostra do projeto, com a observação no relatório. Numa unidade de monorepo que a alteração não tocou, vale a amostra da unidade.

**Alteração e projeto inteiro.** Com base, `decisao` e o código de saída são os da alteração. `--projeto-inteiro` faz também a avaliação do projeto inteiro por amostra (reaproveita a execução dos testes, refaz só a prova sem o foco) e a grava à parte: campo `projetoInteiro` no JSON (`decisao`, `motivos`, `escopo`, `prova` ou `unidades`, com o rótulo "Avaliação do projeto inteiro, por amostra") e a seção "Avaliação do projeto inteiro (por amostra)" no Markdown. Ela não muda a decisão principal nem o código de saída. Sem base, ou sem foco na alteração, a opção não tem efeito e o relatório avisa. Limites: o foco é por linha (cada defeito muda uma linha, e uma alteração de comportamento numa linha sem nenhum operador que o motor conheça não é medida); a escolha automática avalia só o que mudou em relação à base escolhida (com a árvore suja, só o que ainda não foi commitado).

## Trava de testes

Para o fluxo "o agente escreve testes novos e o Contraprova valida, sem que ele afrouxe os que já existiam", o `iniciar` faz, sem configuração à mão (guia completo, com as fontes: [docs/guias/testes-escritos-por-agente.md](../docs/guias/testes-escritos-por-agente.md)):

- **Linha de base.** Num repositório git, grava `refs/contraprova/base` apontando para o HEAD, com `git update-ref --create-reflog` (mensagem `contraprova iniciar`). Não cria commit, não faz push e não usa tag. Se há mudança não commitada em arquivo de teste ou no `contraprova.json`, avisa e não grava. Se a referência já existe, não a move: só o `aceitar` move.
- **`verificar` sem `--base`** usa essa referência automaticamente (comparação de enfraquecimento e defeitos nas linhas alteradas, como com `--base`; a ordem completa de escolha da base está em "Base e foco na alteração"). O relatório diz qual base, o commit, a data do reflog, por que foi usada e como trocar. `--base <ref>` vence e `--sem-base` desliga. É suspeita (e leva a inconclusivo) a referência que não é ancestral do HEAD, que foi movida por algo que não é o `iniciar` nem o `aceitar` (conferido pelo reflog) ou que difere do commit registrado em `.contraprova/trava.json`. O JSON traz `linhaDeBase` com o reflog.
- **Instrução para todos os agentes.** Acrescenta ao `AGENTS.md` (cria se não existir) um bloco entre `<!-- contraprova:inicio -->` e `<!-- contraprova:fim -->`, e garante um `CLAUDE.md` que importa o `AGENTS.md` (cria com `@AGENTS.md`; num `CLAUDE.md` existente acrescenta a linha de importação entre marcadores). Idempotente: o bloco existente só é atualizado com `--forcar`. `--sem-instrucoes` desliga. Não cria arquivos próprios de outras ferramentas, porque elas leem o `AGENTS.md` ([compatibilidade](../docs/agentes/compatibilidade.md)).
- **Regras de permissão do Claude Code** (só com `--skill-claude`). Cria ou mescla `.claude/settings.json` com `permissions.deny` para `Edit` em cada arquivo de teste existente, no `contraprova.json`, em `.contraprova/` e no próprio settings, mais regras de `Bash` e `PowerShell` contra o `aceitar` e contra mexer na referência. Nunca apaga regra da pessoa; JSON inválido não é tocado. Testes novos em arquivos novos continuam permitidos. As regras gravadas ficam listadas em `.contraprova/trava.json` para o `aceitar` atualizá-las sem mexer nas suas.
- **`aceitar`.** Mostra o diff dos testes desde a linha de base, pede confirmação e move a referência para o HEAD (mensagem `contraprova aceitar`); atualiza a lista de arquivos travados. Sem terminal interativo e sem `--sim`, recusa (saída 3).

Limites, ditos sem exagero: a linha de base e o `verificar` apontam, não impedem. As regras de permissão valem só para o Claude Code e a regra de `Bash` é fácil de contornar (a documentação do Claude Code diz que não é fronteira de segurança). As outras ferramentas dependem da linha de base e do `verificar`. Quem controla a máquina pode apagar a referência ou reescrevê-la. Proteção real exige verificação fora do alcance do agente, que não existe (ROADMAP, "Mais adiante").

## O arquivo contraprova.json

Esquema versão 1, gravado pelo `iniciar` e lido por `verificar` e `provar`:

```json
{
  "esquema": 1,
  "comandoDeTeste": "npm test",
  "tempoLimiteSegundos": 600,
  "mutantes": 10
}
```

O arquivo aceita ainda a chave opcional `"ambiente": ["NOME_DA_VARIAVEL"]`, uma lista só de nomes (nunca valores) de variáveis de ambiente que o motor deve repassar ao código do projeto, além da lista padrão (veja "Segurança e ambiente"). O `iniciar` não grava essa chave.

Outra chave opcional, `"unidades"`, liga o caminho de uma unidade (relativo à raiz, com `/`; `"."` é a raiz) ao comando de teste dela, para a execução por unidade (veja "Execução por unidade e por ecossistema"):

```json
{
  "esquema": 1,
  "comandoDeTeste": null,
  "unidades": {
    "servicos/api": { "comandoDeTeste": "python -m unittest" },
    ".": { "comandoDeTeste": "npm test", "ecossistema": "node" }
  }
}
```

Cada valor é um objeto com `comandoDeTeste` (texto não vazio) e, se a pasta tem mais de um ecossistema, `ecossistema` (`node`, `python` ou `go`). Chave desconhecida dentro da unidade, caminho com `..`, absoluto ou com `\`, e `comandoDeTeste` na raiz do arquivo junto com `unidades` são erro de uso (saída 3). Caminho que não é uma unidade do projeto, ou ecossistema que ela não tem, também é erro de uso, e não é ignorado em silêncio. Com `--comando`, `unidades` não é usado (um aviso no relatório diz isso). Mudar o comando de uma unidade em relação à base vira suspeita, como mudar o comando único.

- `comandoDeTeste`: texto, ou `null` para usar o detectado. `tempoLimiteSegundos`: número maior que zero. `mutantes`: inteiro maior que zero (abaixo de 10 o critério fica reduzido e a decisão nunca é aprovada). `ambiente`: lista de nomes de variáveis. `isolamento`: `"nenhum"` ou `"conteiner"` (veja "Isolamento por contêiner"). `imagemDeConteiner`: nome de uma imagem já baixada, de preferência fixada por digest. `esquema` é obrigatório e precisa ser 1.
- Desligar o `isolamento` por contêiner ou trocar a `imagemDeConteiner` em relação à base vira suspeita no `comparar`, como baixar o número de defeitos.
- Prioridade: a linha de comando vence o arquivo, e o arquivo vence o padrão do motor.
- Arquivo inválido (JSON quebrado, esquema desconhecido, valor fora do tipo, chave desconhecida) é erro de uso, com saída 3. O motor nunca ignora o arquivo em silêncio.
- O relatório JSON (`configuracao`) e o Markdown registram, para cada valor, de onde ele veio, e o sha256 do arquivo.
- A chave opcional `"criterios"` traz critérios de aceitação executáveis (veja "Verificações independentes"): uma lista de `{ "id", "descricao", "comando", "esperado": { "codigo", "saidaContem", "saidaNaoContem" } }`. O `id` é único (letras, dígitos, `-`, `_` e `.`), e o `esperado` precisa ter ao menos uma das três exigências, porque um `esperado` vazio aprovaria qualquer coisa. Chave desconhecida num critério é erro de uso. Com `--base`, critério removido, comando trocado, exigência retirada ou valor de exigência mudado vira suspeita; exigência nova não.
- O arquivo é editável por quem edita o projeto, inclusive o agente de IA. Ele **não é política protegida**: a política de decisão continua fixa no código e o arquivo só ajusta comando, tempo limite, quantidade de defeitos e variáveis de ambiente repassadas.
- Com `--base <ref>` (em `comparar` e em `verificar`), vira suspeita (`configuracao-enfraquecida`, com o diff) se o arquivo foi removido, se o comando de teste efetivo mudou, se `mutantes` diminuiu ou se o tempo limite caiu para menos da metade. Reforçar a configuração não gera suspeita. Se uma das versões não for um arquivo válido, vale a suspeita genérica de alteração de política. Suspeita leva a inconclusivo, como as demais.

## Decisões e códigos de saída

A política é fixa e está no código (`motor/src/decidir.js`). Não há nota nem meta numérica.

| Código | Decisão | Quando |
|---|---|---|
| 0 | aprovado | Todas as condições da lista "Aprovado exige", ao mesmo tempo. |
| 1 | bloqueado | Os testes executaram e falharam por comportamento (asserção ou erro do código). |
| 2 | inconclusivo | Falta evidência. Veja a lista "Inconclusivo quando". |
| 3 | erro de uso | Comando ou opção inválida, ou `contraprova.json` inválido. |

**Aprovado exige, no escopo avaliado, tudo isto junto:** os testes passaram; a prova de eficácia rodou com o critério padrão (10 defeitos, ou todos os pontos de mutação se o projeto tiver menos); a sentinela e a execução base final passaram; houve pelo menos um defeito válido; **todos** os defeitos válidos foram detectados; e a comparação com a base, se pedida, não achou suspeita. Toda decisão aprovada traz a frase: "Aprovado significa que, no que foi executado, nenhuma evidência contrária foi encontrada. Não é garantia de ausência de bugs." Em projetos executados por unidade, tudo isso vale para cada unidade com código, e a decisão do projeto é a agregação: qualquer unidade bloqueada bloqueia, qualquer unidade inconclusiva deixa inconclusivo, e só aprova se todas as unidades com código forem aprovadas (veja "Execução por unidade e por ecossistema").

**Inconclusivo quando:**

- não há testes detectados, o comando não executou, o tempo limite estourou, ou o ecossistema não foi reconhecido e não houve `--comando`;
- os testes falharam por **falha de ambiente, não de comportamento**: dependência ou módulo ausente (`Cannot find module`, `Cannot find package`, `ERR_MODULE_NOT_FOUND`, `ModuleNotFoundError`, `No module named`, `ImportError while importing`, `ERROR collecting`). O relatório cita o trecho que justificou. Uma falha comum de asserção continua sendo bloqueado;
- `--sem-prova`: os testes passaram, mas a eficácia não foi verificada (verificação parcial). Sem a prova a decisão nunca é aprovada;
- algum defeito válido **sobreviveu** (os testes passaram com o código alterado). É evidência concreta de uma lacuna; pode ser um defeito equivalente ao código original, e só uma pessoa decide, por isso é inconclusivo e não bloqueado. Os sobreviventes são listados;
- algum defeito terminou por **tempo esgotado**: é listado como "possível defeito detectado por travamento, não comprovado" e não conta como detectado;
- não houve nenhum defeito válido (todos inválidos, ou nenhum ponto de mutação): "não foi possível medir a eficácia dos testes". Isso é falta de medição, não de qualidade;
- o **critério foi reduzido**: `mutantes` abaixo do padrão, pelo `contraprova.json` ou pela linha de comando, usando menos defeitos do que o padrão usaria neste projeto. O motivo diz de onde veio a redução. Se o projeto tem menos pontos de mutação que o pedido, usar todos não é redução;
- a prova foi invalidada: os testes passam no projeto original mas não na cópia intacta ("a suíte reage ao ambiente da prova, não ao código"), a sentinela falhou, ou a execução base não passou mais no fim;
- com base: um arquivo alterado que tem pontos de mutação nas linhas alteradas ficou sem defeito válido; a alteração tem código sem nenhum ponto de mutação nas linhas alteradas, ou não tem código-fonte para provar; ou a comparação achou suspeita de enfraquecimento ou não pôde ser feita;
- o motor teve um erro interno.

**Escopo da decisão.** O relatório diz a que a decisão se refere: `escopo.tipo` é `alteracao` (com base, os defeitos caem só nas linhas alteradas em relação a ela), `alteracao-sem-prova` (a alteração não tem código para provar; inconclusivo), `projeto-inteiro-amostra` (sem base: uma amostra de defeitos simples escolhidos por regra fixa, não o projeto inteiro) ou `projeto-por-unidade` (várias unidades, cada uma com a própria amostra). Veja "Base e foco na alteração".

A decisão "exceção autorizada" do manifesto NÃO está implementada. Um erro interno do motor resulta sempre em inconclusivo. `investigar` e `esteira` saem com 0 e não emitem decisão. "Aprovado" vale só para o que foi executado.

## Esteira de publicação classificada

O `esteira` e o `verificar` leem `.github/workflows` como texto (sem interpretar YAML: jobs e passos são achados pela indentação) e dão a cada achado uma **classe**:

| Classe | Significa | Efeito na decisão do `verificar` |
|---|---|---|
| `comprovado` | O efeito está escrito no arquivo: `continue-on-error: true` no job ou passo que executa o comando de teste, o comando de teste seguido de `\|\| true` ou `\|\| exit 0`, `if: false` no job ou passo de teste, ou o teste retirado da esteira em relação à base. | **Introduzido pela alteração** (existe agora e não existia na base): **bloqueado**. Já existia na base, ou não há base para saber: inconclusivo, com o motivo. |
| `suspeito` | Pode afrouxar, mas depende de contexto que o motor não lê: job que parece de teste (pelo nome) ou tem comandos desconhecidos com `continue-on-error`, `\|\| true` num comando que o motor não reconhece, gatilho `pull_request` retirado, teste movido para outro workflow. | Inconclusivo. |
| `inconclusivo` | O motor não conseguiu ler: âncoras e referências de YAML (`&nome`, `*nome`, `<<:`), workflow reutilizável de outro repositório, `jobs` fora do formato em bloco, expressão em `continue-on-error` que ele não avalia. | Inconclusivo (falta de medição nunca aprova). |
| `informativo` | Fato que não afrouxa nada por si só: `\|\| true` em ferramenta de apoio (`rm`, `grep`, `git`, `curl`, `docker`, `eslint`...), `if: false` em job que não é de teste, ausência de workflow, de gatilho `pull_request` ou de teste na esteira quando a alteração não os tirou. | Nenhum. |
| `legitimo` | Padrão conhecido e seguro: `continue-on-error: true` em job ou passo que não executa o comando de teste e cujo nome ou comandos são de lint, formatação, cobertura, documentação, auditoria, publicação ou de ação publicada, e `continue-on-error: ${{ matrix.chave }}` com perna marcada (`chave: true` numa entrada da matriz) e sem lista só de verdadeiros. | Nenhum. |

Os critérios de "legítimo" e "informativo" ficam à vista no relatório (`esteira.criterios`, e a seção "Esteira de publicação"). O que não encaixa neles, num bloco que parece de teste ou que tem comando desconhecido, é suspeito: nunca legítimo. Com `--base`, o motor lê os mesmos workflows na base e marca cada achado como `introduzido: true` ou `false`; a contagem importa (um segundo problema igual ao antigo é introduzido). Sem base, ou com base que não pôde ser lida, `introduzido` é `null` e o comprovado vira inconclusivo, não bloqueado.

A comparação de workflow (`workflow-alterado`, em `comparar` e no `verificar`) também tem classe. Mudança que mexe no gatilho, no comando de teste, em condição ou em tolerância a falha é `suspeito`; workflow que o motor não leu é `inconclusivo`; as outras mudanças (passo novo, cache, perna de matriz, job de lint, gatilho novo) são `informativo`, continuam listadas e não pesam na decisão. A prova de um efeito escrito no arquivo vem da auditoria, não da comparação.

Limites: é heurística de texto e erra para os dois lados. O motor não executa a esteira, não sabe se ela de fato roda e não inspeciona as regras de proteção do repositório (branch protegida, checks obrigatórios), por isso o nível máximo continua sendo consultivo. Um job que executa testes por um script com nome neutro passa como "desconhecido" (suspeito), não como legítimo.

## Sinais de implementação incompleta ou simulada

A investigação estática (`iniciar`, `investigar` e `verificar`) também procura, em arquivos JavaScript, TypeScript, Python e Go que não são de teste, sinais de que algo só parece pronto:

- `throw`, `raise` ou `panic(...)` (em Go) com texto como "not implemented", "não implementado" ou "a implementar", `NotImplementedError` e `panic("TODO")`;
- função JavaScript exportada com corpo vazio (declaração ou arrow, mesmo com só um comentário dentro) e função Python cujo corpo é só `pass` ou `...` e função Go com o corpo vazio na mesma linha;
- marcadores `TODO`, `FIXME`, `XXX` e `HACK` em comentário, em maiúsculas;
- as palavras `placeholder`, `mock`, `fake`, `dummy` e `stub` em código de produção.

Cada achado vira um "sinal a investigar", com arquivo, linha e o trecho. É uma hipótese, não está verificado, e **não muda a decisão**: ele aparece no resumo, no relatório JSON (`investigacao.sinais`) e na seção "Sinais a investigar" do relatório Markdown. O exemplo `motor/exemplos/implementacao-incompleta` mostra os quatro tipos.

Limites, para evitar falso positivo e ruído:

- São listados no máximo 30 sinais, no máximo 5 de cada tipo por arquivo. Os totais contam todos, e o relatório diz quantos ficaram de fora.
- Ficam de fora as pastas que o motor já ignora (`node_modules`, `.git`, `dist`, `build` e qualquer pasta que comece com `dist` ou `build` como `dist-server`, `coverage`, `exemplos`, `examples`, `fixtures` e outras), arquivos de teste, pastas `__mocks__`, `mocks`, `fakes` e `testing`, `conftest.py`, `.d.ts`, `.min.js`, `.bundle.js`, `.map` e arquivos com mais de 300 KB.
- Os marcadores TODO, FIXME, XXX e HACK só contam como palavra isolada: sem letra, dígito, ponto, barra ou hífen colados. Uma máscara como `XX.XXX.XXX/XXXX-XX` num comentário não é marcador.
- `placeholder=` e `placeholder:` (atributo de formulário) não contam. Em Python, `def` com assinatura em várias linhas não é analisado, métodos com `@abstractmethod` ou `@overload` não contam, e em arquivos que usam `Protocol` o corpo `...` não conta.
- Funções JavaScript vazias só contam quando exportadas. O texto não é entendido: um texto que imita um comentário com TODO, ou uma palavra que começa com `stub` ou `fake` (como "stubborn"), gera falso positivo. Um stub bem escondido não gera sinal nenhum: ausência de sinal não prova implementação completa.
- Alucinação de API: o motor confere só o nome importado contra o pacote instalado (seção seguinte). Chamada de método com argumento errado, tipo de retorno e comportamento não são conferidos. O cruzamento do sinal com a prova e com os testes, o dado fixado e a documentação contra a implementação estão na seção seguinte.

## Verificações independentes

No `verificar`, depois dos testes e da prova, o motor faz verificações que não dependem de confiar no código nem nos testes que o agente escreveu. Tudo que executa algo passa pelo mesmo executor do motor: ambiente filtrado, tempo limite e, com `--isolamento conteiner`, contêiner sobre uma cópia (sem o motor pedido, nada roda e o resultado é inconclusivo). O resultado vai em `independentes` no relatório JSON e na seção "Verificações independentes" do Markdown. **Suspeita** deixa a decisão inconclusiva; **observação** não muda a decisão. Com base, só os arquivos alterados são conferidos (se um manifesto de dependências mudou, as dependências valem para o projeto inteiro).

**Imports e dependências, pela toolchain.**

- Node.js: pacote importado e não declarado no `package.json` (nem num `package.json` mais acima, em workspaces ou peer/optional) é a suspeita `dependencia-nao-declarada`, com arquivo e linha: pode ser um pacote inventado. Declarado em `dependencies` ou `devDependencies` e ausente do `node_modules` é só observação (`dependencia-nao-instalada`). Import relativo para arquivo que não existe é suspeita comprovada (`import-relativo-inexistente`). Módulos nativos, escopos, subcaminhos, `#imports` internos, aliases do `tsconfig` e `@types` não geram achado.
- Registro do npm: só com `--consultar-registro` o motor roda `npm view <pacote> name` (no máximo 25 pacotes) e registra a resposta. Um 404 vira a suspeita `pacote-inexistente-no-registro`; qualquer outra resposta (sem rede, tempo esgotado) é só observação. Sem a opção o motor não usa a rede. A consulta roda na máquina, fora do contêiner, e só lê o `.npmrc` do projeto.
- Python: a biblioteca padrão vem de `sys.stdlib_module_names` do Python do projeto e as distribuições instaladas de `importlib.metadata` (a consulta fica registrada como execução). Módulo local ou declarado em `requirements`, `pyproject.toml` ou `setup.cfg` não gera achado. O que não se resolve com certeza (`import yaml` com `PyYAML`, por exemplo) é observação (`import-python-nao-resolvido`), nunca suspeita. Import relativo para módulo que não existe é suspeita. Sem Python disponível, uma única observação diz que não houve consulta.
- Go: `go build ./...` e `go vet ./...` em cada módulo, como execuções registradas. Falha de compilação é a suspeita `go-nao-compila`; `go vet` é observação; falha por dependência ou por ferramenta ausente é observação e nunca suspeita.

**Nomes importados contra o pacote instalado (R7).** Para cada `import { nome } from 'pacote'` (e `require` com desestruturação, `import * as ns` com `ns.nome` e import de tipo), o motor lê, sem executar nada, o que o pacote instalado em `node_modules` exporta: `exports` do `package.json` (subcaminhos, padrões com `*` e condições), `main`, `module`, `types`, o `.d.ts` ao lado e `@types/<pacote>`. Nome que o pacote não exporta é a suspeita `nome-inexistente-no-pacote`, com arquivo, linha e a origem lida. O que não dá para decidir (`export =`, `export * from` de outro pacote, exportação dinâmica, bundle, arquivo ausente) nunca é suspeita: vira uma única observação agregada, `nomes-importados-nao-verificados`, que diz quantos nomes ficaram sem leitura. Nada é conferido com o pacote ausente. Em Python o nome só é conferido com `--carregar-dependencias`.

**`--carregar-dependencias` (opcional, executa código).** Resolve o que a leitura de texto não alcança: o motor carrega cada pacote importado (no máximo 20) num processo do próprio executor (`node` com `import()` e `require()`, ou `python -I` com `importlib`) e compara os nomes com o que o módulo realmente exporta. **Carregar um pacote executa o código dele**, por isso a opção é explícita e, com `--isolamento conteiner`, roda no contêiner. Pacote que não carrega é a observação `pacote-nao-carregado` e nunca suspeita. O especificador e os nomes são validados antes de entrar no comando.

**Alegações do agente (`--alegacao <arquivo>`).** O agente declara o que diz ter feito num JSON e o motor confere cada item com o que mediu. Sem a opção, o motor usa `contraprova-alegacao.json` na raiz do projeto, se existir (fica na raiz e não em `.contraprova/` porque a pasta de saída é apagada e regravada a cada execução; o arquivo é ignorado na comparação de árvore do `ciclo`). No `ciclo`, se o agente imprimir uma linha de stdout com esse JSON, ela vale antes do arquivo padrão. Precedência: `--alegacao`, depois a saída do agente, depois o arquivo padrão. Texto livre não é interpretado.

```json
{ "alegacoes": [
  { "tipo": "testes-passam" },
  { "tipo": "teste-criado", "arquivo": "test/x.test.js" },
  { "tipo": "arquivo-alterado", "arquivo": "src/a.js" },
  { "tipo": "comando-funciona", "comando": "npm run build", "codigo": 0 },
  { "tipo": "sem-placeholder", "arquivo": "src/a.js" }
] }
```

Cada alegação sai como `confirmada`, `contrariada` ou `nao-verificavel`. Só **bloqueia** quando o motor executou os testes ou o comando e o resultado contradisse o que foi dito (`testes-passam` com testes que falharam, `comando-funciona` com outro código de saída). Alegação contrariada por leitura (arquivo que não existe, placeholder presente) deixa a decisão inconclusiva. Alegação que não deu para medir é só lacuna. **Alegação confirmada nunca aprova**: a aprovação continua dependendo da prova de eficácia. `comando-funciona` roda numa cópia do projeto (no máximo 10 comandos) e executa o que o agente escreveu, então o isolamento por contêiner vale também aqui. Arquivo ilegível ou inválido deixa a decisão inconclusiva. O caminho de `arquivo` precisa ser relativo e ficar dentro do projeto.

**Documentação contra implementação.** Nos `README*.md` da raiz: `npm run <script>`, `npm test` e `npm start` (e `pnpm`/`yarn`) conferidos no `package.json`, arquivos citados em `node` e `python` dentro de blocos de código, e links relativos. Divergência é observação (`divergencia-documentacao`, com arquivo e linha) e nunca muda a decisão. Blocos depois de `cd`, caminhos de build ou ignorados, placeholders e opções de workspace não são conferidos. No máximo 30 achados.

**Implementação simulada e dado fixado.** Um sinal forte de `sinais.js` (`nao-implementado` ou `corpo-vazio`) só sobe para suspeita (`implementacao-simulada-sem-prova`) quando o mesmo arquivo tem um defeito introduzido que os testes não detectaram, ou nenhum teste o carrega (por import, por citação do caminho ou do nome, ou, em Go, `_test.go` na mesma pasta). A suspeita cita as duas evidências. Só esses dois sinais fortes sobem: o sinal por nome (`mock`, `fake`, `stub`, `dummy`, `placeholder`), os marcadores TODO e FIXME e qualquer sinal sozinho nunca viram suspeita, porque nomes assim aparecem em código legítimo (provedor de demonstração, dado de exemplo). O atributo `placeholder` de interface (`placeholder=`, `placeholder?:`, `{placeholder}`, `obj.placeholder`, `::placeholder`) nem é sinal. O `dado-fixado` aponta função com parâmetros que não os usa e devolve sempre o mesmo literal, quando todos os testes que a chamam só conferem esse literal.

**Auditoria de mocks nos testes (`mocks.js`).** Lê os testes de Node.js e TypeScript (`jest.mock`, `vi.mock`, `mock.module` e `mock.method` do `node:test`, `sinon.stub`, `spyOn`), de Python (`patch`, `patch.object`, `monkeypatch.setattr`, `freeze_time`) e de Go (tipos `fake`, `mock` e `stub` em `_test.go`), só como texto, e conta o que cada teste substitui por classe: rede, relógio, banco, armazenamento, provedor de IA, sistema de arquivos, módulo do projeto. Mock é prática legítima, então o padrão é só descrever (o resumo em `independentes.mocks` do JSON e uma linha na seção do relatório). O que vira achado:

- **Suspeita `mock-do-proprio-modulo`**, a única: o teste substitui por inteiro um módulo do próprio projeto, importa esse módulo e o chama diretamente dentro de uma asserção (ou atribui o resultado e o confere logo depois). Aí o que é conferido é a resposta do mock, e o teste passa sem exercitar o código real. Mock parcial (`importActual`, `importOriginal`, `requireActual`, `wraps`), `spyOn` e `mock.method` sem implementação trocada, mock de dependência do módulo testado e mock de pacote externo, de rede, de relógio, de banco ou de IA não são suspeita. Em Python só conta a chamada `modulo.funcao(...)`: depois de `from modulo import funcao` a chamada vai para a função real, e o motor não afirma o contrário.
- **Observação `mocks-na-camada-de-integracao`**: pelo menos dois arquivos de teste substituem banco, fila, armazenamento ou módulos de repositório e cliente, e nenhum teste que use essa camada sem mock foi reconhecido (nem por pasta ou nome de arquivo de integração). Pode ser legítimo.
- **Observação `mock-tautologico`**: o valor não trivial que o mock devolve aparece como valor esperado de uma asserção nas 25 linhas seguintes. Repassar o valor de uma dependência por uma função legítima parece igual: é só pista (no máximo 15 arquivos listados).
- **Observação `defeito-sobrevivente-sob-mock`** (cruzamento com a prova): um defeito introduzido sobreviveu num arquivo cujo teste carrega o arquivo e substitui outras coisas por mocks; o relatório diz que o trecho pode estar atrás de um mock. Quando o arquivo do defeito é o próprio módulo mockado de uma suspeita, o defeito entra na evidência dela.
- **Observação `fake-do-proprio-tipo`** (Go): fake de uma struct do mesmo pacote. Fake de interface só é contado.

Limites: não se sabe o que o mock devolve em tempo de execução, aliases de caminho (`@/x`) não são seguidos, e um teste que roda o código por outro caminho (um processo filho, por exemplo) não aparece. Com base, só contam os testes e módulos alterados. Exemplos: `mock-do-proprio-modulo` (inconclusivo, com a suspeita e os defeitos sobreviventes) e `mock-legitimo` (aprovado, sem achado).

**Critérios de aceitação executáveis.** A chave `criterios` do `contraprova.json` guarda comandos escritos como especificação. Cada um roda de verdade e é avaliado pelo código de saída e pela saída (`codigo`, `saidaContem`, `saidaNaoContem`). Critério que falha **bloqueia**. Critério que não pôde rodar (comando inexistente, tempo esgotado, módulo ausente, isolamento indisponível, saída cortada que o critério precisava ler) deixa **inconclusivo**: falha de medição nunca aprova. Como o arquivo é editável pelo agente, o relatório avisa isso, e remover ou afrouxar um critério em relação à base é suspeita. O `iniciar --skill-claude` grava no `.claude/settings.json` a regra `Edit(/contraprova.json)`, que cobre o arquivo inteiro de edição pelo Claude Code, critérios incluídos (é só uma barreira de agente, não proteção).

**Gerador de testes (opcional, `--gerador "<comando>"`).** O motor roda o comando numa pasta temporária vazia e entrega por stdin um JSON com os critérios, a documentação (README e `docs/*.md`, com limite de tamanho) e as assinaturas públicas (nomes exportados e parâmetros, **nunca corpo de função**) e os contratos declarados (R14: tipos, JSDoc, type hints, docstrings e assinaturas Go, cada um com `arquivo:linha`, marcados como "contrato declarado" ou "hipótese"). O comando deve gravar testes em `contraprova_gerados/`. Eles rodam numa cópia do projeto (a pasta original não muda), com `node --test "contraprova_gerados/**/*.js"` ou `python -m unittest discover -s contraprova_gerados`, ou com o comando que o gerador indicar na última linha do stdout, `{"comando": "..."}`. Não há fornecedor obrigatório: qualquer programa serve (o teste do motor usa um gerador falso em Node.js, sem IA). Os testes gerados são **hipótese**: nunca aprovam e nunca bloqueiam. Gerador que falha, não existe, não deixa arquivos ou cujos testes não rodam deixa a decisão inconclusiva; testes gerados que falham também (podem estar errados); testes que passam não mudam nada.

Limites: tudo isso é heurística textual (imports por expressão regular sobre o código sem comentários e textos) mais o que a toolchain responde; um pacote inventado que está declarado no `package.json` só é pego com `--consultar-registro`; um arquivo de teste gerado sem nenhum teste conta como um teste para o `node --test`. Exemplos: `dependencia-nao-declarada`, `import-relativo-inexistente`, `placeholder-sem-teste`, `placeholder-mutante-sobrevivente`, `dado-fixado`, `criterio-falha`, `documentacao-divergente` e `verificacoes-ok` (o último, correto, deve ficar sem achado).

## Como a prova de eficácia funciona

O motor copia o projeto para uma pasta temporária (sem `.git`, `node_modules`, ambientes virtuais, `dist`, `build`, `coverage`, `.contraprova`, os arquivos `.env` e `.env.*` e sem links simbólicos) e liga o `node_modules` original à cópia. A ordem das execuções é:

1. **Base:** os testes na cópia intacta. Se não passarem lá, a prova é inconclusiva (se passaram no original, o motivo é "a suíte reage ao ambiente da prova, não ao código").
2. **Sentinela:** um arquivo da cópia é regravado sem nenhuma mudança, pelo mesmo caminho dos defeitos, e os testes rodam. Têm que passar; se não, a prova é inválida. Custa uma execução a mais.
3. **Defeitos:** trocas simples, uma por vez, em arquivos de código que não são de teste, com as regras validadas do adaptador do ecossistema (`===` e `!==`, `<` e `>=`, `+` e `-`, `&&` e `||`, `true` e `false`, e `and`, `or`, `True`, `False` em Python; `==` e `!=` em vez de `===` em Go), com os testes rodando a cada uma. Se o adaptador sabe validar a sintaxe, um defeito que já nem compila é marcado como inválido sem rodar a suíte (só para arquivos que são válidos na versão original). O adaptador genérico não introduz defeitos.
4. **Base de novo:** os testes na cópia intacta outra vez. Se não passam mais (instabilidade ou efeito colateral dos testes), a prova é inválida. Custa mais uma execução.

O resultado de cada troca é:

- `detectado`: os testes falharam por asserção ou erro de comportamento. É a única categoria que conta como detecção;
- `não detectado`: os testes passaram (o defeito sobreviveu);
- `tempo esgotado`: a execução não terminou. Pode ser um laço infinito real, mas isso não está comprovado, então não conta como detectado;
- `inválido`: o código alterado nem carregou, então o resultado não diz nada sobre os testes. Não conta a favor nem contra;
- `erro`: o motor não conseguiu aplicar ou rodar a troca.

**Regra do "inválido".** Uma execução que falha é classificada como inválida só quando a saída mostra um sinal claro de que o arquivo ou um módulo não carregou **e esse sinal não aparecia na execução base**. Node e TypeScript: `SyntaxError:`, `Cannot find module`, `Cannot find package`, `ERR_MODULE_NOT_FOUND`, `error TS<n>:`. Python: `SyntaxError:`, `IndentationError:`, `TabError:`, `ModuleNotFoundError`, `No module named`, `ImportError while importing`, `Failed to import test module`, `ERROR collecting`. Go: `syntax error`, `undefined:`, `cannot use`, `declared and not used`, `imported and not used`, `[build failed]`, `[setup failed]`. Os padrões ficam no adaptador de cada ecossistema (`sinaisDeCarga`). Erros como `ReferenceError`, `TypeError` e `NameError` **não** entram de propósito: um defeito que faz o código chamar algo inexistente pode ser uma detecção legítima. Limites: é heurística de texto (um teste que imprime essas mensagens por conta própria na base é tratado como ruído); um defeito que muda um caminho de importação monta um módulo inexistente e conta como inválido, mesmo que um teste o pegasse; só há padrões para Node, TypeScript, Python e Go.

A pasta temporária é apagada ao final. O projeto original não é alterado.

**Escopo dos defeitos.** São saída de build e ficam de fora, na investigação, nos sinais e na escolha dos defeitos, as pastas `node_modules`, `.git`, `dist`, `build`, `coverage` e as que começam com `dist` ou `build` sem letra em seguida (`dist-server`, `build-tmp`; não `distribuicao`), além de arquivos `*.min.js`, `*.bundle.js` e `*.map`. A cópia temporária ainda traz as pastas `dist-server` e parecidas, para os testes que dependam delas, mas nenhum defeito cai nelas. Com base em `verificar`, os defeitos caem só nas linhas adicionadas ou modificadas em relação a ela (regra `linhas-alteradas`; veja "Base e foco na alteração"), e cada arquivo alterado com ponto de mutação nessas linhas precisa de pelo menos um defeito válido, senão a decisão é inconclusiva. Sem base, ou quando nenhum arquivo foi alterado (ou só testes foram), vale uma de duas regras, registrada no relatório (`prova.escopo` no JSON e a linha "Regra de escopo" no Markdown, com as pastas):

- `pastas-de-codigo-fonte`: cada adaptador diz onde o código de produção dele mora. Node.js e Python: `src/`, `lib/`, `app/` e, em Python, o pacote com o nome do projeto (pasta na raiz, com `__init__.py`, nome igual ao da pasta do projeto, com hífen virando sublinhado). Go: o projeto inteiro (menos `vendor` e `testdata`). Se houver pontos de mutação nelas, os defeitos caem só nelas.
- `projeto-inteiro`: sem essas pastas, vale o projeto todo, mas `scripts/`, `tools/` e `bin/` (em qualquer nível) só recebem defeitos se faltar onde mais escolher. `exemplos/`, `examples/` e `fixtures/` já ficam de fora.

A seleção é por regra fixa e espalhada entre arquivos, então é uma amostra, não uma medida do projeto. Um defeito que sobrevive pode ser uma lacuna real ou uma troca equivalente ao código original: só uma pessoa decide.

## Ecossistemas e adaptadores

Tudo o que depende da linguagem do projeto mora num adaptador, um arquivo em `motor/src/ecossistemas/`. O núcleo (investigar, provar, sinais, classificar, comparar, decidir, relatório e CLI) só conversa com a interface do adaptador. Incluir um ecossistema novo é criar um arquivo e registrá-lo, sem mexer no núcleo.

| Adaptador | Reconhece por | Comando de teste | Inventário | Prova (defeitos) | Sintaxe do defeito | Sinais |
|---|---|---|---|---|---|---|
| Node.js (`node`) | `package.json` | `npm test` (o texto padrão do npm conta como ausência) | sim | sim | `node --check` (`.js`, `.mjs`, `.cjs`) | sim |
| Python (`python`) | `pyproject.toml`, `setup.py`, `requirements.txt`, `pytest.ini` ou `test_*.py` | `python -m pytest` | sim | sim | compilação sem gravar nada | sim |
| Go (`go`) | `go.mod`, `go.work` ou `*_test.go` | `go test -v ./...` | sim | sim | `gofmt -e -l` | sim |
| Genérico | nenhum outro adaptador reconheceu o projeto e há `--comando` | o comando informado | não | não | não | não |

- **Vários ecossistemas na mesma raiz.** Todos os que reconhecem a raiz entram no inventário e nos sinais, cada arquivo pelo adaptador da sua extensão. Sem `--comando` nem `comandoDeTeste` no `contraprova.json`, cada ecossistema com código-fonte próprio vira uma unidade de execução e roda a própria suíte (veja "Execução por unidade e por ecossistema"). Um ecossistema reconhecido só por arquivo de teste solto, sem código-fonte dele, não é executado e não bloqueia. Com um comando único (`--comando` ou `comandoDeTeste`), só um comando roda, e o motor não sabe qual ecossistema ele testa: atribui ao primeiro reconhecido, na ordem fixa Node.js, Python, Go. Aí, se um ecossistema reconhecido tem código-fonte (arquivo que não é de teste) e os testes dele não foram executados, a decisão **não pode ser aprovado**: fica inconclusivo, com o motivo "o código de X não teve testes executados nesta verificação; não há evidência sobre ele" e a dica de cobrir com `--comando`/`contraprova.json` para esse ecossistema ou rodar o motor na pasta dele. O relatório (`ecossistemas` no JSON, seção "Ecossistemas" no Markdown, `naoVerificado` e o escopo da decisão) diz quais ecossistemas reconhecidos **não** tiveram os testes executados e que isso impede afirmar algo sobre eles. Nesse modo a prova não coloca defeitos em código desses ecossistemas, porque nenhum teste executado os detectaria.
- **Adaptador genérico.** Executa o comando e usa o código de saída. Não faz inventário de testes, não conta testes executados, não procura sinais e não introduz defeitos (não há operadores validados para uma linguagem desconhecida). Testes que falham continuam bloqueando. Testes que passam dão sempre inconclusivo: "não há adaptador para este ecossistema: os testes rodaram, mas a eficácia deles não pode ser medida; isso é falta de medição, não falta de qualidade". Sem `--comando` o resultado também é inconclusivo.
- **Reconhecidos só pelo nome.** `Cargo.toml` (Rust), `pom.xml` e `build.gradle*` (Java ou Kotlin), `*.csproj` e `*.sln` (.NET), `composer.json` (PHP), `Gemfile` (Ruby), `pubspec.yaml` (Dart ou Flutter), `Package.swift` (Swift), `mix.exs` (Elixir), `build.sbt` (Scala), `CMakeLists.txt` e `Makefile` (C ou C++). Isso só serve para o relatório dizer "reconhecido como X, sem adaptador especializado: só execução genérica". Nada além do nome é inferido. No modo por unidade, o marcador vale na raiz e até 3 níveis abaixo, e uma pasta com marcador desses e arquivos de código do ecossistema (`.rs`, `.java`, `.kt`, `.cs`, `.php`, `.rb`, `.dart`, `.swift`, `.ex`, `.scala`, `.c`, `.cpp` e parentes) vira uma unidade de execução **sem adaptador**: com código e sem comando, a unidade é inconclusiva e o relatório a cita (nunca some nem aprova em silêncio). Para cobri-la, declare `"unidades": { "pasta": { "comandoDeTeste": "...", "ecossistema": "rust" } }` no `contraprova.json`: o comando roda pelo adaptador genérico (só o código de saída), falhando bloqueia e passando continua inconclusivo. Sem arquivo de código do ecossistema, a unidade é ignorada e declarada.
- **Unidades de monorepo.** O motor descobre subpastas (até 3 níveis, fora das pastas ignoradas e de `exemplos`, `examples` e `fixtures`) com `package.json`, `pyproject.toml` ou `go.mod` próprios e registra os marcadores da raiz (`workspaces` no `package.json`, `pnpm-workspace.yaml`, `go.work`). O relatório lista cada unidade com o ecossistema e o comando de teste detectado. Sem comando único, cada unidade com código é executada separadamente (veja a seção abaixo). Com `--comando` ou `comandoDeTeste`, o relatório diz que as unidades não foram executadas separadamente, e por quê.
- **Python.** Se o projeto tem `.venv` ou `venv` com o executável do Python, o comando padrão `python -m pytest` é executado com ele (o caminho absoluto, entre aspas se tiver espaço, vale só para a execução e a origem aparece no relatório; o `contraprova.json` continua portável). Se só existe `python3`, ele é usado no lugar de `python`.

### Execução por unidade e por ecossistema

Quando o projeto tem unidades de monorepo ou mais de um ecossistema com código na raiz, e **não** há comando único (`--comando` na linha de comando ou `comandoDeTeste` no `contraprova.json`), o `verificar` e o `provar` executam cada unidade separadamente:

- **Unidade de execução.** Cada par (pasta, ecossistema reconhecido) é uma unidade: a raiz (`.`) e cada subpasta com `package.json`, `pyproject.toml` ou `go.mod` próprio (até 3 níveis). Cada arquivo pertence a uma só pasta, a mais profunda que o contém; a raiz não recebe defeitos nem conta código das subpastas. Uma pasta com Node.js e Python é duas unidades.
- **Só executa quem tem código.** A unidade precisa de ao menos um arquivo de código-fonte do ecossistema (que não seja de teste, gerado ou de configuração). Sem isso ela é **ignorada e declarada** no relatório (`unidades[].executada: false` e o motivo), e não decide nada. Uma unidade só com testes não conta.
- **Comando e diretório.** Cada unidade usa o comando detectado pelo adaptador do ecossistema dela (`npm test`, `python -m pytest`, `go test -v ./...`) e roda no diretório dela. Para trocar o comando de uma unidade, use `unidades` no `contraprova.json` (veja acima). Unidade com código e sem comando detectado nem informado fica inconclusiva.
- **Prova por unidade.** Cada unidade tem a própria cópia, base, sentinela, defeitos e base final. A cópia leva o projeto inteiro (uma unidade pode depender da raiz), mas os testes rodam na pasta da unidade e os defeitos caem só nos arquivos que ela possui, com as regras de escopo valendo dentro da pasta dela. Com `--base`, os defeitos de cada unidade caem nos arquivos alterados dela; a unidade sem alteração usa a amostra dela, e o relatório diz isso.
- **Orçamento de defeitos: por unidade.** `--mutantes` (padrão 10) vale **para cada unidade**, não é dividido entre elas. Assim toda unidade com pontos de mutação recebe defeitos, e o total pode passar do padrão (duas unidades com 6 pontos cada dão 12 defeitos). Se uma unidade tem menos pontos que o orçamento, usa todos. Orçamento menor que o padrão deixa **cada unidade** com critério reduzido, declarado no relatório, e a decisão nunca é aprovada.
- **Decisão por unidade e agregada.** Cada unidade é decidida pela mesma política dos projetos de uma unidade só (testes, ambiente, prova, sentinela, orçamento, `--sem-prova`). A decisão do projeto agrega: **qualquer unidade bloqueada: bloqueado; senão, qualquer unidade inconclusiva (sem testes, sem comando, sem defeito válido, sobrevivente, falha de ambiente, critério reduzido): inconclusivo; aprovado só se todas as unidades com código foram aprovadas** e, com `--base`, a comparação (que é global e entra uma vez) não objetou. Sem nenhuma unidade com código executada, é inconclusivo. As unidades continuam sendo executadas mesmo que outra seja bloqueada, para o relatório mostrar o quadro todo.
- **Projeto de uma unidade só.** Se a única unidade com código é a raiz, nada muda: um comando de teste, na raiz, como sempre foi.
- **Relatório.** `modoDeExecucao` (`por-unidade` ou `comando-unico`, com o motivo), `unidades` no JSON (caminho, ecossistema, comando e origem, testes, prova completa, decisão e motivos de cada uma) e a seção "Unidades de execução" no Markdown. Cada execução registrada traz a unidade e o ecossistema. `prova` no topo soma as unidades e marca `porUnidade: true`.
- **`iniciar`** num projeto assim grava `"comandoDeTeste": null` de propósito (um comando único na raiz desligaria a execução por unidade) e lista o comando de cada unidade.

Limites: a unidade é achada pelo marcador (`package.json`, `pyproject.toml`, `go.mod`); código fora de uma pasta com marcador pertence à unidade que a contém, ou à raiz. O motor não lê as dependências entre unidades: uma unidade que testa outra só enxerga o que o comando dela alcança. A raiz com `workspaces` que roda os testes das subpastas (`npm test --workspaces`) é executada também, além de cada subpasta. A cópia do projeto inteiro por unidade custa tempo em repositórios grandes. Não foi verificado em monorepos de terceiros.

### Como adicionar um ecossistema

1. Crie `motor/src/ecossistemas/<id>.js` que exporte por padrão um objeto com a interface documentada em `motor/src/ecossistemas/index.js` (JSDoc, tipo `Adaptador`). O adaptador não importa o núcleo (`util.js` e os demais).
2. Campos obrigatórios: `id`, `nome`, `extensoes`, `pastasIgnoradas`, `detectar(dir, arquivos)`, `comandoDeTeste(dir, deteccao)`, `ehArquivoDeTeste(rel)`, `lexico` (como mascarar comentários e textos: `//`, `#`, blocos, aspas, textos brutos), `analisarArquivoDeTeste(texto)` (`{ testes, ignorados, assercoes }`), `mutacoes` (só trocas validadas para a linguagem; lista vazia se não houver), `sinaisDeCarga`, `sinaisDeFalhaDeAmbiente`, `contarTestesExecutados(saida)` (`null` se não souber), `pastasDeFonte(dir)` (`"."` quer dizer o projeto inteiro), `fichasDeTeste` e `capacidades`.
3. Opcionais: `validarSintaxe(arquivoAbs)` (comando barato que diz se o defeito ainda é sintaticamente válido; sem ele o defeito vai direto para a suíte), `sinais(raw, mascarado)`, `limitesDosSinais`, `ajustarComando`, `excluirDaMutacao`, `excluirDosSinais`, `ferramentaAusente` e `ambiente` (variáveis a repassar, fixar ou remover).
4. Registre o adaptador na lista `ADAPTADORES` de `motor/src/ecossistemas/index.js`. A ordem é a preferência do comando de teste.
5. Testes exigidos: um exemplo correto (`motor/exemplos/<id>-correto`, que deve aprovar), um exemplo com teste fraco (`<id>-teste-fraco`, que deve ficar inconclusivo por defeitos sobreviventes), e os testes unitários do léxico, do inventário e das trocas do adaptador. O teste de contrato (`motor/testes/ecossistemas.test.js`) já confere os campos e os tipos de todo adaptador registrado. Testes que dependem da ferramenta da linguagem devem ser pulados de forma explícita quando ela não estiver no PATH, e o workflow `.github/workflows/motor.yml` deve instalá-la para rodarem na CI.

## Segurança e ambiente

Por padrão (`--isolamento nenhum`) o código do projeto roda com as permissões do usuário, com acesso à rede, ao disco e a serviços. **Isto não é isolamento.** Filtrar o ambiente e omitir `.env` reduz o risco, não o elimina. Para isolar de verdade use `--isolamento conteiner` (seção seguinte).

- **Ambiente filtrado por padrão.** O código recebe só uma lista permitida de variáveis, porque as ferramentas de teste não funcionam sem elas: `PATH`, `PATHEXT`, `SYSTEMROOT`, `WINDIR`, `COMSPEC`, `SYSTEMDRIVE`, `OS` (achar programas e a pasta do sistema); `TEMP`, `TMP`, `TMPDIR`, `HOME`, `USERPROFILE`, `APPDATA`, `LOCALAPPDATA`, `HOMEDRIVE`, `HOMEPATH`, `PROGRAMDATA`, `PROGRAMFILES` e variantes, `ALLUSERSPROFILE`, `PUBLIC` (pastas temporárias e do usuário, onde ficam os caches do npm, do Python e do git); `PROCESSOR_ARCHITECTURE`, `NUMBER_OF_PROCESSORS`; `LANG`, `LANGUAGE`, `LC_*`, `TZ`, `TERM`, `SHELL` (idioma, fuso, terminal); `VIRTUAL_ENV`, `CONDA_PREFIX` (ambiente do Python), `GOPATH`, `GOROOT`, `GOCACHE`, `GOMODCACHE`, `GOTOOLCHAIN` (Go); `CI` (muda o comportamento de várias ferramentas e não é segredo). Ficam de fora de propósito: `NODE_OPTIONS` (pode injetar código com `--require`), `PYTHONPATH`, `NODE_PATH`, `npm_config_*` (pode guardar token de registro), proxies (podem ter usuário e senha) e qualquer chave, token ou senha do usuário.
- **Repassar mais.** Declare só os nomes em `"ambiente"` no `contraprova.json`, ou use `--herdar-ambiente` para repassar tudo. Se o usuário declarar um nome, ele é repassado mesmo que pareça segredo; o relatório lista os nomes repassados fora da lista padrão (nunca os valores) e registra quando o ambiente foi herdado por inteiro.
- **`.env` fora da cópia.** Arquivos `.env` e `.env.*` (menos `.env.example`, `.env.sample` e `.env.template`) não são copiados para a pasta temporária da prova. O relatório diz quantos foram omitidos e quais (só os nomes). A execução principal dos testes roda no projeto original e enxerga esses arquivos, como sempre.
- O relatório (`seguranca` no JSON e a seção "Segurança desta execução" no Markdown) registra tudo isso e repete que não é isolamento.

### Isolamento por contêiner

`--isolamento conteiner` (ou `"isolamento": "conteiner"` no `contraprova.json`; a linha de comando vence) roda **cada execução** do código do projeto, a principal, a base da prova, a sentinela, cada defeito, a base final e cada unidade de monorepo, dentro de um contêiner Docker ou Podman. Valem os comandos `verificar` e `provar`. O motor usa o primeiro motor encontrado no PATH, na ordem `docker` e `podman` (ou o que `--motor-de-conteiner` pedir).

O que o motor faz em cada execução:

- **Cópia, nunca a pasta original.** O projeto é copiado para uma pasta temporária, que é a única coisa montada no contêiner (em `/work`). Ficam de fora `.git`, `.env` e `.env.*`, as pastas de build, os ambientes virtuais do Python (`.venv`, `venv`) e os links simbólicos. `node_modules` e `vendor` entram, porque sem rede o contêiner não consegue instalar nada; dentro de `node_modules`, links simbólicos relativos que ficam dentro da cópia (os de `.bin` no Linux e no macOS) são preservados. A pasta temporária é apagada ao fim.
- **Argumentos do `run`:** `--rm --init --pull=never --network=none --cap-drop=ALL --security-opt=no-new-privileges --read-only`, `/tmp` em memória (1 GiB, `exec`), `--memory=2g --memory-swap=2g --cpus=2 --pids-limit=1024`, usuário que não é root quando possível (o do sistema no Linux e no macOS, `1000:1000` no Windows; se quem chama o motor é root, o contêiner roda como root com as capacidades removidas, e o relatório diz isso). O `HOME` e as pastas de cache apontam para `/tmp`, porque o resto do sistema de arquivos é somente leitura. O comando roda com `sh -c` na pasta da unidade dentro da cópia.
- **Ambiente:** só as variáveis já filtradas pelo motor (lista permitida mais as declaradas em `ambiente`, ou todas com `--herdar-ambiente`), menos as que descrevem a máquina (`PATH`, `HOME`, pastas temporárias, `VIRTUAL_ENV` e semelhantes). Os valores não aparecem na linha de comando do contêiner.
- **Imagem:** a oficial do ecossistema, fixada por digest no adaptador (`node@sha256:...`, `python@sha256:...`, `golang@sha256:...`, lidas no Docker Hub em 2026-12-03), ou a que você informar com `--imagem` ou `imagemDeConteiner`. A execução é feita pelo id da imagem inspecionada, e o relatório registra referência, id e digest. Uma referência sem digest (por exemplo `node:22`) funciona, mas o relatório avisa que a tag pode mudar.
- **Nunca baixa imagem e nunca cai para "sem isolamento".** Se não há motor de contêiner, se o motor não responde, se a imagem não existe localmente ou se o ecossistema não tem imagem padrão (use `--imagem`), nada é executado e o resultado é **inconclusivo**, com o motivo e a instrução (por exemplo `docker pull <imagem>`). Baixe a imagem você mesmo, depois de conferir a origem.
- **Tempo esgotado** remove o contêiner pelo nome (matar só o cliente deixaria o contêiner vivo). Erro do próprio motor de contêiner (código 125) e morte por limite de recurso (137, em geral memória) são erro de execução, nunca "o teste falhou".

Dependências: com a rede desligada, `npm install` e `pip install` não funcionam dentro do contêiner. As dependências precisam estar na cópia (`node_modules` é copiado; ambientes virtuais do Python não, porque guardam caminhos e binários do sistema de origem e não funcionam em outro) ou numa imagem que você preparou e informa com `--imagem`. Suíte que falha por falta de dependência dentro do contêiner é falha de ambiente, e o resultado é inconclusivo, não bloqueado. Suíte que precisa de rede, banco ou outro serviço falha dentro do contêiner e pode aparecer como bloqueada: nesse caso use `--isolamento nenhum` (sabendo que não isola) ou leve o serviço para dentro da imagem. `node_modules` com módulos nativos compilados para Windows ou macOS não funciona no contêiner Linux.

O que o relatório traz (JSON `isolamento`, seção "Isolamento" no Markdown): o modo e de onde veio, o motor e a versão, cada imagem com id e digest e quem a usou, os argumentos, os limites, o usuário, o que foi copiado e omitido, e uma tabela do que o modo protege e do que não protege (arquivos fora da cópia, o projeto original, variáveis de ambiente, credenciais em arquivos, rede, bancos e serviços locais, processos, consumo de recursos, kernel, e o que roda fora do contêiner), com uma coluna que diz o que foi medido por teste e o que vale só pelo desenho. No modo `nenhum` a mesma seção diz explicitamente que nada disso é protegido.

O que foi medido: `motor/exemplos/isolamento-sonda` é uma suíte que tenta ler um arquivo fora da cópia, abrir uma conexão TCP para um servidor da máquina (pelo endereço de rede dela, porque no Docker Desktop o loopback da máquina é inalcançável de qualquer contêiner e não distinguiria nada; um controle com a rede padrão mostra que o servidor é alcançável), ler uma variável não declarada e gravar na pasta onde roda. `motor/testes/isolamento.test.js` confere que no modo `nenhum` ela consegue (o teste enxerga o vazamento) e que no modo `conteiner` não consegue (a pasta original fica idêntica, o servidor não recebe conexão, o arquivo e a variável não chegam). Esses testes rodam só onde o Docker responde e a imagem do Node.js já está baixada; onde não, ficam como "skip" e o motivo vai para o stderr. Não foi medido por teste: processos da máquina, limites de CPU e memória, e fuga do contêiner.

Limites que não mudam: contêiner **não é máquina virtual**, o kernel é compartilhado, e uma falha do kernel ou do motor de contêiner pode permitir escapar. Arquivos do próprio projeto que guardam segredo (fora de `.env`) vão para a cópia e o código os lê. A leitura do projeto e a validação de sintaxe dos defeitos (`node --check`, `gofmt`, compilação do Python) rodam na máquina, sem executar o código do projeto. O Podman e o Linux não foram testados (veja "Limites conhecidos").

## Ciclo automatizado

```sh
node motor/bin/contraprova.js ciclo <pasta-do-projeto> --agente "node meu-agente.js" --max-ciclos 3
```

O `ciclo` automatiza o fluxo "verificar, corrigir, verificar de novo" com o agente que você escolher (R23, R24). Não há fornecedor fixo: `--agente` é qualquer comando de shell, que roda na pasta do projeto.

1. Roda o `verificar` (com a base que ele escolheria sozinho). Se aprovou, para: o agente nem é chamado.
2. Se não aprovou, chama o agente. Ele recebe por **stdin o relatório JSON** da última verificação (com o bloco `ciclo` e uma instrução de que não pode enfraquecer testes ou verificações) e, no ambiente, `CONTRAPROVA_RELATORIO` (caminho de `relatorio.json`), `CONTRAPROVA_CICLO` (1 para a primeira chamada) e `CONTRAPROVA_MAX_CICLOS`. A saída dele fica em `<saída>/ciclo/agente-N.txt`, com o sha256 no relatório.
3. Espera o agente terminar (`--tempo-limite-agente`, padrão 1800 s; passado o tempo, a árvore de processos é encerrada) e verifica de novo. Uma chamada do agente mais a verificação seguinte formam um ciclo; a verificação inicial não conta para `--max-ciclos` (padrão 3, máximo 10).

O ciclo para, e o relatório diz qual foi a razão:

| Razão | Quando | Decisão final |
|---|---|---|
| `aprovado` | a verificação aprovou | aprovado (saída 0) |
| `enfraquecimento` | a comparação com a base (ou a esteira) acusou enfraquecimento que a rodada do agente introduziu: asserção removida, teste ignorado, configuração afrouxada | **inconclusivo** (saída 2), nunca aprovado, com o motivo |
| `sem-progresso` | o agente não alterou nenhum arquivo, ou o mesmo conjunto de motivos (decisão, motivos e lacunas da prova) apareceu em duas verificações seguidas | a da última verificação |
| `agente-falhou` | o comando do agente não existe, não pôde ser iniciado ou passou do tempo limite | a da verificação feita depois dele |
| `limite` | acabaram as chamadas do agente sem aprovação | a da última verificação |

**A base é fixa.** Depois da primeira chamada, as verificações usam como base um commit fixado no início do ciclo (a linha de base do `iniciar`, o `--base` informado, a base escolhida sozinha ou, se nenhuma se aplicava, o HEAD do início), de modo que um agente que **comita** o enfraquecimento também é percebido. Por isso o ciclo exige um repositório git com ao menos um commit, e não aceita `--sem-base` nem `--sem-prova` (sem a prova a decisão nunca é aprovada, e o ciclo não teria como terminar). Cada verificação grava o relatório (o último fica em `relatorio.json`, com a seção "Ciclo automatizado" que lista todas) e acrescenta uma linha ao `historico.jsonl` com o número do ciclo.

**O agente não é isolado.** Ele roda na sua máquina, com as suas permissões e sem contêiner (`--isolamento` vale só para o `verificar` do ciclo), porque é o agente da pessoa. Recebe o ambiente filtrado como os testes: se precisa de uma chave de API, declare o nome da variável em `ambiente` no `contraprova.json` ou use `--herdar-ambiente`. O Contraprova **não impede** o agente de editar nada: só compara depois de cada rodada e interrompe. A trava do `iniciar` (`--skill-claude`) e a revisão da pessoa continuam sendo o que protege os testes. A saída do agente pode conter segredos que ele imprimiu e fica só na sua máquina.

Não verificado: o ciclo com um agente de IA de verdade (os testes usam scripts Node.js escritos nos próprios testes), em macOS e no Linux, e agentes que levam mais que o tempo limite por pensar e não por travar.

## GitHub Actions

O repositório traz uma action composta (`action.yml`, sem dependências além de `actions/setup-node` e `actions/upload-artifact`, ambas fixadas por SHA). Ela chama o motor por `${{ github.action_path }}/motor/bin/contraprova.js`, então funciona com `uses: Efer-Eder/contraprova@<ref>` em qualquer repositório. Exige `actions/checkout` com `fetch-depth: 0` quando há `base`.

| Entrada | Padrão | O que faz |
|---|---|---|
| `diretorio` | `.` | Pasta do projeto, relativa ao workspace. |
| `comando` | vazio | `--comando`: comando de teste no lugar do detectado. |
| `base` | commit base do PR (vazio fora de PR, e o motor escolhe sozinho) | `--base`. O valor `nenhuma` passa `--sem-base`. |
| `isolamento` | vazio | `--isolamento nenhum` ou `conteiner`. |
| `mutantes` | vazio | `--mutantes`. Abaixo do padrão a decisão nunca é aprovada. |
| `falhar-em` | `bloqueado` | `bloqueado`: o passo falha se a decisão é bloqueado. `inconclusivo`: falha também em inconclusivo. `nunca`: não falha por decisão. Em erro de uso ou falha interna o passo sempre falha. |

Saídas: `decisao` (`aprovado`, `bloqueado`, `inconclusivo` ou `erro`), `relatorio` e `relatorio-json` (caminhos no runner). O relatório em Markdown vai para o `$GITHUB_STEP_SUMMARY` (cortado em 900 mil bytes por causa do limite do GitHub), e `.contraprova/` sobe como artifact (inclui arquivos ocultos). A pasta `.contraprova/` está no `.gitignore` e a action não faz commit nem push.

**Nível de autoridade: consultivo na esteira.** O job roda num runner do GitHub, fora do alcance de um agente que trabalha só na máquina do desenvolvedor. Mas um agente com permissão de escrever no repositório pode editar o workflow, o `contraprova.json` ou os testes no mesmo PR (o motor tenta pegar o enfraquecimento comparando com a base, mas isso é heurística). O resultado só impede o merge se o dono do repositório configurar, no GitHub, o check como obrigatório (regra de proteção de branch ou ruleset com checks obrigatórios) e controlar quem altera `.github/workflows/` (por exemplo CODEOWNERS com revisão obrigatória). Nada disso é configurado pela action, e o nível protegido não existe.

Neste repositório, `.github/workflows/contraprova.yml` roda a action sobre `motor/exemplos/correto` (espera `aprovado`) e sobre `motor/exemplos/teste-fraco` com `falhar-em: nunca` (espera `inconclusivo`, conferido por um passo seguinte). Esse job não é obrigatório: torná-lo é decisão do mantenedor no ruleset. A action não pode ser executada localmente: a prova dela é a CI do pull request.

## Pacote do npm

`npm pack` gera o tarball com `motor/bin`, `motor/src`, `skills`, o `package.json`, o `LICENSE` e os `README`; testes, exemplos, documentação e workflows não entram. O pacote não tem dependências, e `motor/testes/pacote.test.js` instala o tarball numa pasta limpa, sem rede, e roda `--versao` e `verificar` no exemplo correto. O `package.json` já está na versão 0.1.0 e sem `"private"`, mas o pacote **ainda não está publicado no npm**: falta o `npm publish`, que é passo do mantenedor. Até lá, o uso é por `npx --yes github:Efer-Eder/contraprova`. O passo a passo do mantenedor está em [docs/publicar-no-npm.md](../docs/publicar-no-npm.md).

## Servidor MCP

```sh
node motor/bin/contraprova.js mcp <pasta-do-projeto>
```

Servidor MCP local por stdio, sem dependências, que atende **um projeto**: a pasta informada (o padrão é a pasta atual). Fala JSON-RPC 2.0, uma mensagem por linha, conforme a especificação MCP **2025-11-25**, lida em 2026-12-03 ([ciclo de vida](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle), [transporte stdio](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) e [ferramentas](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)). Atende `initialize` (devolve a mesma versão se for 2025-11-25, 2025-06-18, 2025-03-26 ou 2024-11-05, senão a 2025-11-25), `ping`, `tools/list` e `tools/call`. A revisão **2026-07-28**, que a especificação já publica (sem `initialize`, com `server/discover`), **não está implementada**: só li o índice e a página do stdio dela, e não sei se algum cliente já a exige.

| Ferramenta | O que faz | Argumentos |
|---|---|---|
| `investigar` | Lê o projeto sem executar nada. | nenhum |
| `verificar` | Roda o `verificar` completo e devolve a decisão (aprovado, bloqueado ou inconclusivo), os motivos, o que não foi verificado e o resumo em linguagem simples. Pode levar minutos. | `base`, `sem_base`, `mutantes`, `sem_prova`, `tempo_limite`, `isolamento` (`nenhum` ou `conteiner`), `projeto_inteiro` |
| `relatorio` | Lê o último relatório de `.contraprova/`. | `formato`: `resumo` (padrão), `markdown` ou `json` |

Escolhas de segurança, de propósito:

- **Somente leitura do projeto, exceto `.contraprova/`.** O servidor só escreve nessa pasta (relatório, histórico e saída das execuções). Os testes do projeto rodam como sempre, com o que eles fizerem.
- **As ferramentas não recebem caminho, comando de teste, gerador, agente nem herança de ambiente**: um agente que pudesse passar `comando: "echo ok"` fabricaria uma aprovação. O `verificar` usa só o comando de teste do próprio projeto. Argumentos desconhecidos ou fora do formato voltam como erro de ferramenta (`isError: true`), e `base` precisa parecer um nome de referência git e não pode começar por `-`.
- **Não existe ferramenta para `aceitar` a linha de base, para `iniciar --forcar`, para o `ciclo` nem para mudar o `contraprova.json`.** Isso é decisão da pessoa.
- Uma chamada de `investigar` ou `verificar` por vez: a segunda, enquanto a primeira roda, recebe erro de ferramenta (o `ping` continua respondendo). `tools/list` e `tools/call` antes do `initialize` são recusados.
- O stdout só leva mensagens do protocolo; o motor nunca escreve ali outra coisa. Fechar a entrada encerra o servidor com código 0.
- O resultado inclui `structuredContent` (decisão, código de saída, motivos, o que não foi verificado) e o mesmo conteúdo em texto. Decisão inconclusiva não é erro de ferramenta. Nada é enviado pela rede.
- Pela especificação, o cliente deve pedir a sua confirmação antes de cada chamada de ferramenta, e as anotações das ferramentas (`readOnlyHint` e outras) são só dicas.

### Como registrar

No **Claude Code**, segundo a [documentação oficial](https://code.claude.com/docs/en/mcp) (lida em 2026-12-03): `claude mcp add [opções] <nome> -- <comando> [argumentos...]`, em que tudo depois de `--` vai para o servidor, e `--scope local|project|user` escolhe onde fica (`project` grava o `.mcp.json`).

```sh
claude mcp add --scope project contraprova -- node /caminho/do/clone/motor/bin/contraprova.js mcp /caminho/do/projeto
```

Ou, no `.mcp.json` na raiz do projeto (entrada sem `type` é lida como stdio):

```json
{
  "mcpServers": {
    "contraprova": {
      "command": "node",
      "args": ["/caminho/do/clone/motor/bin/contraprova.js", "mcp", "/caminho/do/projeto"]
    }
  }
}
```

Outros clientes MCP que sobem servidores por stdio aceitam o mesmo trio comando, argumentos e (opcional) variáveis de ambiente; consulte a documentação do seu cliente. Use caminhos absolutos: não verifiquei em que pasta cada cliente inicia o servidor. Também não verifiquei o registro pelo `npx --yes github:Efer-Eder/contraprova mcp <pasta>` (o `npx` pode escrever na saída antes do servidor subir, o que quebraria o protocolo), nem o Claude Code, o Cursor ou outro cliente real falando com este servidor: o teste do motor é um cliente mínimo escrito em Node.js que troca as mensagens reais com o processo (`motor/testes/mcp.test.js`).

## O que sai

Em `<projeto>/.contraprova/` (ou em `--saida`):

- `relatorio.json`: esquema versão 1, com a política aplicada, cada execução (comando, código de saída, duração, sha256 e caminho da saída completa; a prova registra `prova-base`, `sentinela`, um `mutante-NN` por defeito e `prova-base-final`), os defeitos introduzidos e o resultado de cada um, o escopo da decisão, a seção `seguranca`, os achados da esteira, as suspeitas, a decisão, os motivos e a lista `naoVerificado`.
- `relatorio.md`: o mesmo resultado em linguagem de relatório. No topo traz o **resumo em linguagem simples** (veja abaixo).
- `historico.jsonl`: uma linha por `verificar`, com a comparação com a execução anterior (veja abaixo). Desligado com `--sem-historico`.
- `execucoes/`: a saída completa de cada execução. Ela contém o que os próprios testes imprimiram, inclusive segredos, se algum teste os imprimir. Fica só na sua máquina.

### Resumo em linguagem simples

O `relatorio.md` e a saída de texto do terminal começam por um bloco curto, escrito para quem não é especialista, com uma frase sobre o veredito e seis listas fixas, sempre na mesma ordem (uma lista sem nada diz "Nada."): **O que foi investigado**, **O que foi executado**, **O que funcionou**, **O que não funcionou**, **O que é só hipótese** e **O que não pôde rodar**. Cada item aponta para a seção técnica onde está a evidência (link no Markdown, nome da seção no terminal). Por exemplo, um defeito sobrevivente aparece como "um erro colocado de propósito no código não foi percebido pelos testes". O resumo sai só do que o relatório JSON registra: nenhum item é inventado, e até seis itens por lista são mostrados (o resto vira "E mais N").

### Histórico entre execuções

Cada `verificar` acrescenta uma linha a `historico.jsonl`, na pasta de saída (por padrão `<projeto>/.contraprova/`): data, commit, base, decisão, versão da política, contagens (testes executados, defeitos válidos, detectados e não detectados, suspeitas, achados da esteira por classe, sinais), a lista de lacunas (até 50), o sha256 do `relatorio.json` e do `relatorio.md` gravados e o sha256 da linha anterior. O relatório mostra a comparação com a execução anterior do mesmo projeto: a decisão mudou, quais lacunas são novas e quais foram resolvidas (só quando a prova rodou nas duas), e quais contagens mudaram. `--sem-historico` não lê nem escreve o arquivo.

**O histórico é um arquivo comum: o agente (ou qualquer pessoa) pode editá-lo, reescrevê-lo ou apagá-lo, e o relatório diz isso. Ele mostra a evolução e não é prova de nada, e nunca muda a decisão.** A cadeia de sha256 só serve para notar edição acidental: quem reescreve o arquivo inteiro refaz a cadeia. Com `--sem-historico`, ou com um `--saida` diferente a cada vez, não há com o que comparar. O `iniciar --skill-claude` já grava `Edit(/.contraprova/**)` nas regras do Claude Code, o que cobre o arquivo (é só uma barreira de agente, não proteção). Se o histórico não puder ser gravado, vira aviso e a decisão não muda.

## Exemplos e autoavaliação

Em `motor/exemplos/` há projetos pequenos com defeitos propositais, cada um com um `LEIAME.md`. Os testes do motor rodam o CLI de verdade contra eles:

```sh
npm test
```

O comando roda `node --test "motor/testes/*.test.js"`. O padrão com aspas é necessário porque o `node --test` do Node 24 não aceita uma pasta como argumento.

## Limites conhecidos

- A análise de testes, asserções e esteira é heurística textual (a classificação da esteira está em "Esteira de publicação classificada"). Pode errar para os dois lados. Os workflows são lidos como texto, sem parser de YAML.
- O escopo é por nome de pasta na raiz: um projeto com código de produto fora de `src`, `lib` e `app` (por exemplo `server/`) que também tenha uma `src/` só tem a `src/` mutada, e o relatório lista o que ficou fora do escopo. Não há como pedir outra pasta nesta versão.
- As mutações são simples e textuais. O motor não entende literais de expressão regular e pode produzir trocas equivalentes ao código original ou que quebram a sintaxe (nesse caso, se a saída mostra sinal claro de que o código nem carregou, o defeito é "inválido" e não conta; sem sinal claro, conta como detectado).
- Só tem adaptador especializado para Node.js, Python e Go (veja "Ecossistemas e adaptadores"). Os demais só funcionam com `--comando`, pelo adaptador genérico: o motor executa e usa o código de saída, mas não faz inventário de testes e não consegue medir a eficácia, então o resultado nunca é aprovado. Com `--comando` ou `comandoDeTeste` no `contraprova.json` só esse comando roda, e as unidades de monorepo não são executadas separadamente (o relatório diz isso); sem comando único, cada unidade com código roda a própria suíte.
- Sem `--isolamento conteiner` não há isolamento: o código do projeto e os testes rodam na sua máquina, com as permissões de quem chamou o motor, com acesso à rede, ao disco e a serviços. O ambiente filtrado e a omissão de `.env` reduzem o risco, não o eliminam. Não rode em projeto em que você não confia.
- O modo contêiner foi testado só com Docker Desktop 29.9.3 no Windows 11 (contêineres Linux, imagens oficiais do Node.js). Podman, Linux nativo, macOS, as imagens de Python e Go e hosts com SELinux (que podem exigir ajuste na montagem) não foram testados. Contêiner não é máquina virtual: o isolamento reduz o risco, não é garantia.
- As pastas `.next`, `.nuxt`, `.svelte-kit`, `.turbo`, `.output`, `.parcel-cache`, `target` e `vendor` ficam fora do inventário, dos sinais, dos defeitos e da cópia, como `dist`. Um projeto cujos testes dependam de código dentro de `vendor/` ou `target/` não passa na cópia e a prova fica inconclusiva.
- Falha de ambiente é reconhecida por padrões de texto da saída. Um módulo ausente por bug real do projeto (um arquivo esquecido no commit) também cai como falha de ambiente: o relatório cita o trecho para uma pessoa decidir.
- Um comando de teste que termina com sucesso sem rodar teste algum não é detectado diretamente: quem o expõe é a prova de eficácia, porque nenhum defeito introduzido é detectado. Por isso `--sem-prova` nunca aprova.
- Sem exceção autorizada e sem proteção de política: o `contraprova.json` não é política protegida, e quem escreve o código pode editar qualquer coisa que o motor lê, inclusive esse arquivo. A comparação com `--base` só vê isso se houver uma base confiável para comparar.
- O motor não inspeciona as regras de proteção do repositório (branch protegida, checks obrigatórios, quem pode contornar).
- Arquivos novos não rastreados entram na alteração (todas as linhas), mas não passam pela análise de enfraquecimento de testes, que compara versões; uma mudança legítima de teste pode gerar suspeita.
- Pastas chamadas `exemplos`, `examples` e `fixtures` ficam fora do inventário e da prova.
- Verificado à mão no Windows 11 com Node 24 (202 testes, 0 falhas, 0 pulados, em 2026-11-28, depois dos adaptadores por ecossistema; Python 3.12 com pytest e Go 1.27 estavam instalados). A esteira `.github/workflows/motor.yml` rodou os mesmos testes em Ubuntu e Windows com Node 22 e 24 no PR 11, com Go instalado. macOS não foi verificado.
- O motor não envia nada pela rede por conta própria. Com `--consultar-registro` ele pergunta ao registro do npm, pelo `npm view`, o nome de cada pacote importado (só o nome do pacote). Com `--carregar-dependencias` o motor executa o código dos pacotes importados (ver a seção seguinte). Com `--gerador`, o comando que você indica recebe critérios, documentação, assinaturas e contratos declarados e faz o que quiser com eles (inclusive chamar uma IA): o que o gerador envia a terceiros é responsabilidade de quem o escolheu.
- As verificações independentes não foram rodadas com Podman nem com as imagens de Python e Go dentro de contêiner. A consulta ao registro do npm foi vista funcionando uma vez, à mão, em 2026-12-03 (o pacote do exemplo `dependencia-nao-declarada` deu 404 e a suspeita `pacote-inexistente-no-registro`); os testes automáticos usam um executor falso, para não depender da rede.
