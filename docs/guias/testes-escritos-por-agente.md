# Testes escritos por agente sem afrouxar os existentes

Este guia mostra como usar o Contraprova para deixar um agente de IA escrever testes novos sem que ele possa, em silêncio, editar, apagar ou afrouxar os testes que já existiam. O que cada camada protege, e o que não protege, está dito em cada seção. O nível continua sendo **consultivo local**: o Contraprova recomenda, não impede.

## O problema

Quando o agente escreve código e testes, o caminho mais curto para "tudo verde" é mexer no teste: trocar uma asserção, marcar como ignorado, apagar o arquivo, baixar o número de defeitos do `contraprova.json`. O resultado parece sucesso e não é. A defesa tem duas partes: tornar essa mudança difícil para a ferramenta que o agente usa e, sobretudo, torná-la visível para quem revisa.

## O fluxo

1. **Iniciar.** Na raiz do projeto, com a árvore sem mudanças em testes:

   ```sh
   npx --yes github:Efer-Eder/contraprova iniciar . --skill-claude
   ```

   Num repositório git, o `iniciar` grava a linha de base local `refs/contraprova/base`, apontando para o HEAD. Não cria commit, não faz push e não usa tag. Se já houver mudança não commitada em arquivo de teste ou no `contraprova.json`, ele avisa e não grava: commite e rode de novo, para que a linha de base represente testes revisados. Ele também acrescenta ao `AGENTS.md` um bloco curto de regras para agentes (entre marcadores `contraprova:inicio` e `contraprova:fim`) e garante que o Claude Code leia esse arquivo (veja "Instruções para os agentes"). Com `--skill-claude`, cria ou mescla as regras de permissão em `.claude/settings.json`.
2. **Trabalhar numa branch.** O agente escreve código e testes novos, sempre em arquivos novos. Teste antigo que parece errado é relatado à pessoa, não alterado.
3. **Verificar.** `contraprova check` (sinônimo de `verificar`) usa a linha de base sozinho, sem `--base` (sem linha de base, escolhe a base pelas regras de "Base e foco na alteração" em `motor/README.md`, e os defeitos caem só nas linhas alteradas). O relatório diz qual base, por que foi usada e como trocar. Asserção apagada, teste ignorado, arquivo de teste removido ou `contraprova.json` enfraquecido em relação à base viram suspeita, e suspeita leva a inconclusivo. Teste novo bom, em arquivo novo, que mata os defeitos introduzidos, dá aprovado.
4. **Revisar.** A pessoa olha o que mudou nos testes desde a base:

   ```sh
   git diff refs/contraprova/base -- <arquivos de teste>
   ```

5. **Aceitar.** Só depois de revisar, a pessoa roda `contraprova aceitar`. Ele mostra o diff dos testes, pede confirmação e move `refs/contraprova/base` para o HEAD, que passa a incluir os testes novos aceitos. Exige árvore limpa e terminal interativo (`--sim` pula a pergunta, e só deve ser usado pela própria pessoa). Se a trava do Claude Code estiver instalada, o `aceitar` também atualiza a lista de arquivos travados; commite essa mudança.

## O que cada camada protege

| Camada | O que faz | O que não faz |
|---|---|---|
| Linha de base (`refs/contraprova/base`) e `verificar` | Compara testes e `contraprova.json` com um ponto que o agente não escolheu. Funciona com qualquer agente. Registra o commit da linha de base e o reflog da referência. Marca como suspeita uma referência que não é ancestral do HEAD, que foi movida por algo que não é o `iniciar` nem o `aceitar`, ou que diverge do registro em `.contraprova/trava.json`. | Não impede nada: o agente pode editar o teste, e a mudança só aparece no relatório. Quem controla a máquina pode apagar a referência e o reflog e recriá-la. Arquivos novos que o git ainda não rastreia não aparecem na comparação. |
| Regras `permissions.deny` do Claude Code | Barram as ferramentas de edição do Claude Code nos testes existentes, no `contraprova.json`, em `.contraprova/` e no próprio `.claude/settings.json`. Testes novos em arquivos novos continuam permitidos. | Só valem para o Claude Code. A regra de Bash é fácil de contornar (veja abaixo). O agente pode, por exemplo, rodar um script que reescreve o arquivo. |
| Instrução no `AGENTS.md` | Diz a todos os agentes que leem esse arquivo (Codex, Cursor, Copilot e outros) o que não fazer. | É um pedido, não um bloqueio. Um agente pode ignorá-lo. |
| Skill do Contraprova | Detalha o fluxo e o que fazer quando um teste existente parece errado. | Idem: orienta, não impede. |

Para as ferramentas sem regra de permissão equivalente, a proteção é a linha de base mais o `verificar`. A proteção real, que o agente não consiga contornar mesmo com acesso à máquina, exige uma verificação fora do alcance dele, como a esteira do repositório com `main` protegida. Isso está no [ROADMAP](../../ROADMAP.md), em "Mais adiante", e não existe ainda.

## As regras do Claude Code, em detalhe

O `iniciar --skill-claude` acrescenta a `permissions.deny` de `.claude/settings.json`, sem apagar nada que já exista:

- `Edit(/caminho/do/teste)` para cada arquivo de teste existente que o inventário reconheceu;
- `Edit(/contraprova.json)`, `Edit(/.contraprova/**)` e `Edit(/.claude/settings.json)`;
- `Bash(*contraprova*aceitar*)` e `Bash(*refs/contraprova*)`, e as formas equivalentes com `PowerShell(...)`, para barrar o comando `aceitar` e a mexida direta na referência.

Fonte das regras: [documentação oficial de permissões do Claude Code](https://code.claude.com/docs/en/permissions), lida em 2026-12-03. O que ela diz e foi usado aqui:

- Regras `Edit` usam a sintaxe do gitignore, e um `/caminho` com uma barra só é relativo à raiz do projeto quando a regra está no `.claude/settings.json` do projeto. Por isso as regras começam com `/` e o `iniciar` escapa caracteres especiais do gitignore nos nomes (`[`, `]`, `*`, `?`).
- "Edit rules apply to all built-in tools that edit files": uma regra `Edit(...)` cobre também o Write e os demais que editam arquivos. A mesma página diz que uma regra `Write(caminho)` não casa com nada, então o Contraprova escreve `Edit`.
- Regras são avaliadas na ordem deny, ask, allow, e um deny não é anulado por um allow. Regras em `deny` valem para o que as ferramentas de arquivo do Claude Code fazem.
- Uma regra `Bash(...)` casa com o texto do comando que o Claude escreve. A própria documentação diz que não é uma fronteira de segurança em volta do programa: o mesmo programa chamado de outra forma (por caminho, dentro de `sh -c`) não casa. Regras que restringem argumentos de Bash são frágeis. Por isso as regras de Bash do Contraprova são um obstáculo para o caso comum, e não proteção. A mesma página aponta o sandbox e hooks `PreToolUse` para impor de verdade, e isso não é configurado pelo Contraprova.
- Em Bash, os deny de `Edit` valem para redirecionamentos e alguns comandos que o Claude Code reconhece (`sed`, `tee` e semelhantes), mas um subprocesso (um script Python ou Node que abre o arquivo) pode alterar o arquivo sem passar pela regra.

O `iniciar` marca o que gravou em `.contraprova/trava.json` (a pasta costuma estar no `.gitignore`). Ao repetir o `iniciar --skill-claude` ou rodar o `aceitar`, só as regras que estão lá são atualizadas: as suas ficam como estão. Se o `trava.json` for perdido, as regras antigas ficam (o Contraprova não adivinha quais eram dele). Se o `.claude/settings.json` existente não for um JSON válido, o `iniciar` avisa e não mexe nele. Ao mesclar, o arquivo é reescrito com indentação de dois espaços, o que pode mudar a formatação que você usava.

O modo `bypassPermissions` do Claude Code ignora prompts, e a documentação o descreve como próprio para ambientes isolados. Em quem o usa, nenhuma dessas regras deve ser tomada como barreira.

## Instruções para os agentes

O bloco no `AGENTS.md` pede: rodar `check` antes de dizer que terminou; nunca editar, apagar, pular nem afrouxar teste existente nem o `contraprova.json`; escrever testes novos em arquivos novos, a partir da especificação, da documentação ou do comportamento esperado, e não copiando o que a implementação faz; relatar à pessoa um teste antigo que pareça errado; nunca rodar o `aceitar`; só dizer que funciona com decisão `aprovado`. Para não criar o bloco, use `--sem-instrucoes`. Rodar o `iniciar` de novo mantém o bloco; `--forcar` o atualiza.

O Claude Code lê o `CLAUDE.md`, e só lê o `AGENTS.md` se não houver `CLAUDE.md` (veja a [matriz de compatibilidade](../agentes/compatibilidade.md)). Por isso o `iniciar` cria um `CLAUDE.md` com `@AGENTS.md` quando ele não existe. Num `CLAUDE.md` que já existe e não importa o `AGENTS.md`, ele acrescenta, entre marcadores, a linha `@AGENTS.md`, em vez de copiar o texto. Escolhi a importação para manter uma fonte única das regras, como no [ADR 0006](../adr/0006-agents-md-como-fonte-unica-para-agentes.md). O custo é que o Claude passa a carregar todo o `AGENTS.md`, e não só o bloco. Cursor, Codex, Copilot e as demais ferramentas da matriz leem o `AGENTS.md` sem configuração, então o `iniciar` não cria `.cursorrules` nem arquivos próprios delas.

## Um teste antigo parece errado

O agente não o altera. Ele relata à pessoa qual teste, o que ele afirma e por que parece errado, e continua com o resto. A pessoa corrige o teste ela mesma (ou libera a edição), commita e roda `contraprova aceitar` para a correção entrar na linha de base.

## Limites

- Consultivo local: nada aqui impede um agente com acesso à máquina. O que existe é fricção para o caso comum e rastro para a revisão.
- O diff contra a base é uma heurística textual: conta asserções, testes e ignorados. Uma troca de asserção por outra mais fraca, sem mudar a contagem, pode passar.
- A trava não foi exercitada contra o Claude Code real nesta entrega: a sintaxe vem da documentação, e o que os testes do repositório verificam é o conteúdo gravado, não o bloqueio em si.
- Monorepo: as regras são relativas à pasta onde o `iniciar` foi rodado, que deve ser a pasta em que o Claude Code é aberto.
