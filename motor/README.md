# Motor do Contraprova (protótipo)

Protótipo experimental do motor de verificação do Contraprova. É um programa de linha de comando em Node.js, sem dependências, que executa os testes de um projeto de verdade, tenta provar que esses testes conseguem falhar e gera um relatório com a decisão.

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

Verificado em 2026-11-28, no Windows 11 com Node 24, a partir da branch principal e numa pasta fora do repositório: `npx --yes github:Efer-Eder/contraprova verificar . --mutantes 3` deu inconclusivo (saída 2) em `motor/exemplos/teste-fraco` e aprovado (saída 0) em `motor/exemplos/correto`. O comando baixa o código do repositório do projeto e o executa na sua máquina.

## Comandos

| Comando | O que faz |
|---|---|
| `iniciar` (sinônimo `init`) | Faz a investigação estática, sem executar nada do projeto, mostra um resumo em linguagem simples e grava o `contraprova.json` na raiz. Veja a seção "Começando num projeto". |
| `investigar` | Lê o projeto sem executar nada dele. Mostra o ecossistema, o comando de teste, o inventário de testes, os testes ignorados, os arquivos de teste sem asserção reconhecível, os workflows e os sinais de implementação incompleta ou simulada. Tudo isso são observações estáticas, rotuladas como não executadas. |
| `verificar` (sinônimo `check`) | Faz `investigar`, executa o comando de teste, faz a prova de eficácia, audita a esteira e, com `--base`, compara com uma versão anterior. Emite a decisão. |
| `provar` | Só a prova de eficácia. Não emite decisão. |
| `esteira` | Lê `.github/workflows` como texto e aponta o que pode fazer falhas passarem. Não emite decisão. |
| `comparar --base <ref>` | Procura enfraquecimento de testes com `git diff` entre `<ref>` e a árvore de trabalho. Não emite decisão. |

Opções: `--comando "<cmd>"`, `--tempo-limite <segundos>` (padrão 600), `--mutantes <n>` (padrão 10), `--sem-prova`, `--base <ref>`, `--saida <pasta>`, `--json`, `--ajuda`, `--versao`. Só no `iniciar`: `--forcar`, `--com-skill` e `--skill-claude`.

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

- `comandoDeTeste`: texto, ou `null` para usar o detectado. `tempoLimiteSegundos`: número maior que zero. `mutantes`: inteiro maior que zero. `esquema` é obrigatório e precisa ser 1.
- Prioridade: a linha de comando vence o arquivo, e o arquivo vence o padrão do motor.
- Arquivo inválido (JSON quebrado, esquema desconhecido, valor fora do tipo, chave desconhecida) é erro de uso, com saída 3. O motor nunca ignora o arquivo em silêncio.
- O relatório JSON (`configuracao`) e o Markdown registram, para cada valor, de onde ele veio, e o sha256 do arquivo.
- O arquivo é editável por quem edita o projeto, inclusive o agente de IA. Ele **não é política protegida**: a política de decisão continua fixa no código e o arquivo só ajusta comando, tempo limite e quantidade de defeitos.
- Com `--base <ref>` (em `comparar` e em `verificar`), vira suspeita (`configuracao-enfraquecida`, com o diff) se o arquivo foi removido, se o comando de teste efetivo mudou, se `mutantes` diminuiu ou se o tempo limite caiu para menos da metade. Reforçar a configuração não gera suspeita. Se uma das versões não for um arquivo válido, vale a suspeita genérica de alteração de política. Suspeita leva a inconclusivo, como as demais.

## Decisões e códigos de saída

A política é fixa e está no código (`motor/src/decidir.js`). Não há nota nem meta numérica.

| Código | Decisão | Quando |
|---|---|---|
| 0 | aprovado | Os testes passaram e pelo menos um defeito introduzido foi detectado, ou a prova foi desligada com `--sem-prova` (o relatório destaca que a eficácia não foi verificada). |
| 1 | bloqueado | Os testes executaram e falharam. |
| 2 | inconclusivo | Não há testes detectados, o comando não executou, o tempo limite estourou, o ecossistema não foi reconhecido e não houve `--comando`, nenhum defeito introduzido foi detectado, a prova não pôde rodar, a comparação achou suspeita ou o motor teve um erro interno. |
| 3 | erro de uso | Comando ou opção inválida, ou `contraprova.json` inválido. |

A decisão "exceção autorizada" do manifesto NÃO está implementada. Um erro interno do motor resulta sempre em inconclusivo. `investigar` e `esteira` saem com 0 e não emitem decisão. "Aprovado" vale só para o que foi executado.

## Sinais de implementação incompleta ou simulada

A investigação estática (`iniciar`, `investigar` e `verificar`) também procura, em arquivos JavaScript, TypeScript e Python que não são de teste, sinais de que algo só parece pronto:

- `throw` ou `raise` com texto como "not implemented", "não implementado" ou "a implementar", e `NotImplementedError`;
- função JavaScript exportada com corpo vazio (declaração ou arrow, mesmo com só um comentário dentro) e função Python cujo corpo é só `pass` ou `...`;
- marcadores `TODO`, `FIXME`, `XXX` e `HACK` em comentário, em maiúsculas;
- as palavras `placeholder`, `mock`, `fake`, `dummy` e `stub` em código de produção.

Cada achado vira um "sinal a investigar", com arquivo, linha e o trecho. É uma hipótese, não está verificado, e **não muda a decisão**: ele aparece no resumo, no relatório JSON (`investigacao.sinais`) e na seção "Sinais a investigar" do relatório Markdown. O exemplo `motor/exemplos/implementacao-incompleta` mostra os quatro tipos.

Limites, para evitar falso positivo e ruído:

- São listados no máximo 30 sinais, no máximo 5 de cada tipo por arquivo. Os totais contam todos, e o relatório diz quantos ficaram de fora.
- Ficam de fora as pastas que o motor já ignora (`node_modules`, `.git`, `dist`, `build` e qualquer pasta que comece com `dist` ou `build` como `dist-server`, `coverage`, `exemplos`, `examples`, `fixtures` e outras), arquivos de teste, pastas `__mocks__`, `mocks`, `fakes` e `testing`, `conftest.py`, `.d.ts`, `.min.js`, `.bundle.js`, `.map` e arquivos com mais de 300 KB.
- Os marcadores TODO, FIXME, XXX e HACK só contam como palavra isolada: sem letra, dígito, ponto, barra ou hífen colados. Uma máscara como `XX.XXX.XXX/XXXX-XX` num comentário não é marcador.
- `placeholder=` e `placeholder:` (atributo de formulário) não contam. Em Python, `def` com assinatura em várias linhas não é analisado, métodos com `@abstractmethod` ou `@overload` não contam, e em arquivos que usam `Protocol` o corpo `...` não conta.
- Funções JavaScript vazias só contam quando exportadas. O texto não é entendido: um texto que imita um comentário com TODO, ou uma palavra que começa com `stub` ou `fake` (como "stubborn"), gera falso positivo. Um stub bem escondido não gera sinal nenhum: ausência de sinal não prova implementação completa.
- Não procura dados fixados artificialmente de forma geral, alucinações de API nem inconsistência entre documentação e código. Isso continua não existindo.

## Como a prova de eficácia funciona

O motor copia o projeto para uma pasta temporária (sem `.git`, `node_modules`, ambientes virtuais, `dist`, `build`, `coverage` e `.contraprova`, e sem links simbólicos) e liga o `node_modules` original à cópia. Roda os testes na cópia intacta: se não passarem lá, a prova é inconclusiva. Depois aplica trocas simples, uma por vez, em arquivos de código que não são de teste (`===` e `!==`, `<` e `>=`, `+` e `-`, `&&` e `||`, `true` e `false`, e `and`, `or`, `True`, `False` em Python) e roda os testes. O resultado de cada troca é "detectado", "não detectado", "tempo esgotado" (conta como detectado, registrado à parte) ou "erro". A pasta temporária é apagada ao final. O projeto original não é alterado.

**Escopo dos defeitos.** São saída de build e ficam de fora, na investigação, nos sinais e na escolha dos defeitos, as pastas `node_modules`, `.git`, `dist`, `build`, `coverage` e as que começam com `dist` ou `build` sem letra em seguida (`dist-server`, `build-tmp`; não `distribuicao`), além de arquivos `*.min.js`, `*.bundle.js` e `*.map`. A cópia temporária ainda traz as pastas `dist-server` e parecidas, para os testes que dependam delas, mas nenhum defeito cai nelas. Depois vale uma de duas regras, registrada no relatório (`prova.escopo` no JSON e a linha "Regra de escopo" no Markdown, com as pastas):

- `pastas-de-codigo-fonte`: se existir `src/`, `lib/`, `app/` ou o pacote Python com o nome do projeto (pasta na raiz, com `__init__.py`, nome igual ao da pasta do projeto, com hífen virando sublinhado) e houver pontos de mutação nelas, os defeitos caem só nelas.
- `projeto-inteiro`: sem essas pastas, vale o projeto todo, mas `scripts/`, `tools/` e `bin/` (em qualquer nível) só recebem defeitos se faltar onde mais escolher. `exemplos/`, `examples/` e `fixtures/` já ficam de fora.

A seleção é por regra fixa e espalhada entre arquivos, então é uma amostra, não uma medida do projeto. Um defeito que sobrevive pode ser uma lacuna real ou uma troca equivalente ao código original: só uma pessoa decide.

## O que sai

Em `<projeto>/.contraprova/` (ou em `--saida`):

- `relatorio.json`: esquema versão 1, com a política aplicada, cada execução (comando, código de saída, duração, sha256 e caminho da saída completa), os defeitos introduzidos, os achados da esteira, as suspeitas, a decisão, os motivos e a lista `naoVerificado`.
- `relatorio.md`: o mesmo resultado em linguagem simples.
- `execucoes/`: a saída completa de cada execução. Ela contém o que os próprios testes imprimiram, inclusive segredos, se algum teste os imprimir. Fica só na sua máquina.

## Exemplos e autoavaliação

Em `motor/exemplos/` há projetos pequenos com defeitos propositais, cada um com um `LEIAME.md`. Os testes do motor rodam o CLI de verdade contra eles:

```sh
npm test
```

O comando roda `node --test "motor/testes/*.test.js"`. O padrão com aspas é necessário porque o `node --test` do Node 24 não aceita uma pasta como argumento.

## Limites conhecidos

- A análise de testes, asserções e esteira é heurística textual. Pode errar para os dois lados. Os workflows são lidos como texto, sem parser de YAML.
- O escopo é por nome de pasta na raiz: um projeto com código de produto fora de `src`, `lib` e `app` (por exemplo `server/`) que também tenha uma `src/` só tem a `src/` mutada, e o relatório lista o que ficou fora do escopo. Não há como pedir outra pasta nesta versão.
- As mutações são simples e textuais. O motor não entende literais de expressão regular e pode produzir trocas equivalentes ao código original ou que quebram a sintaxe (nesse caso o teste falha e o defeito conta como detectado).
- Só reconhece Node.js (por `package.json`) e Python (por `pyproject.toml`, `setup.py`, `requirements.txt`, `pytest.ini` ou arquivos `test_*.py`). Outros ecossistemas só funcionam com `--comando`, e a investigação de testes é só para arquivos JavaScript, TypeScript e Python.
- Sem isolamento: o código do projeto e os testes rodam na sua máquina, com as permissões de quem chamou o motor, com acesso à rede e aos seus arquivos. Não rode em projeto em que você não confia.
- Sem exceção autorizada e sem proteção de política: o `contraprova.json` não é política protegida, e quem escreve o código pode editar qualquer coisa que o motor lê, inclusive esse arquivo. A comparação com `--base` só vê isso se houver uma base confiável para comparar.
- O motor não inspeciona as regras de proteção do repositório (branch protegida, checks obrigatórios, quem pode contornar).
- A comparação com `--base` não vê arquivos novos ainda não rastreados pelo git, e uma mudança legítima pode gerar suspeita.
- Pastas chamadas `exemplos`, `examples` e `fixtures` ficam fora do inventário e da prova.
- Verificado só no Windows 11 com Node 24 (126 testes, 0 falhas, em 2026-11-28). Linux e macOS não foram verificados à mão: a esteira `.github/workflows/motor.yml` os cobre quando rodar num PR.
- O motor não envia nada pela rede.
