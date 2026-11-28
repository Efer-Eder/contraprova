# Contribuindo com o Contraprova

Obrigado pelo interesse. O Contraprova é uma ferramenta de linha de comando em desenvolvimento, em versão inicial (alpha), de nível consultivo local. O que ele é e o que já faz está em [docs/produto.md](docs/produto.md) e em [motor/README.md](motor/README.md). Este guia diz como contribuir.

Ao participar, você concorda em seguir o [Código de Conduta](CODE_OF_CONDUCT.md).

## O que é bem-vindo

- **Relatar erro**, ou resultado errado em projeto real (falso positivo e falso negativo). É a contribuição mais útil agora.
- Código, testes e correções no motor (`motor/`), na skill (`skills/`) e nos scripts.
- Documentação: correções, clareza, traduções, links quebrados.
- Ideias e melhorias, de preferência com o problema real que você viu.

## Fluxo

1. Faça um fork e clone o seu fork.
2. Crie um branch a partir de `main` no formato `tipo/assunto`, em inglês (por exemplo `fix/detect-skipped-tests`).
3. Faça commits no padrão [Conventional Commits 1.0.0](https://www.conventionalcommits.org/), em inglês, assinados com `-s` se você é contribuidor externo (veja [DCO](#dco-certificado-de-origem-do-desenvolvedor)):

   ```bash
   git commit -s -m "fix(motor): count skipped tests in nested suites"
   ```

4. Rode o que for relevante antes de abrir o PR. Precisa do Node.js 22 ou mais novo:

   ```bash
   npm test
   node motor/bin/contraprova.js verificar . --sem-prova
   ```

   Se mexeu em Markdown, rode também `npx markdownlint-cli2 "**/*.md"`. Se mudou o `AGENTS.md`, rode `bash scripts/sync-agent-adapters.sh` e confira com `--check`. Não edite as cópias geradas à mão.
5. Abra o PR para `main`. O título segue Conventional Commits, porque vira o commit na `main` (squash merge). Preencha o template.
6. Quando os checks obrigatórios estiverem verdes, o PR é mesclado por squash. A `main` não aceita push direto, não é apagada e não tem o histórico reescrito.

Não precisa abrir issue nem esperar resposta antes de mandar um PR. Para uma mudança grande, uma issue curta ajuda a alinhar, mas não é exigida.

## Qualidade técnica

Isto não é burocracia, é o que o projeto defende:

- **Teste com asserção de verdade.** Ele precisa falhar quando o comportamento está errado. Não afrouxe, não ignore e não apague asserção para fazê-lo passar. Ao corrigir um defeito, o teste que o pegaria entra junto.
- **Nenhum check é enfraquecido** (lint, links, segredos, estilo, testes) para um PR passar. Se um check falha, corrija a causa.
- **Nada inventado.** Não descreva comandos, funcionalidades, números, resultados ou fontes que não existem. O que o motor não faz ainda não é apresentado como feito.
- **Evidência real.** No PR, diga o que você executou (comando e resultado) e o que não verificou.
- **Dependência nova** precisa de justificativa no PR (o ganho concreto) e da decisão do mantenedor. O padrão é zero dependências de runtime.
- **Sem segredos, dados pessoais, e-mails, IPs nem caminhos locais** de máquina.

## Estilo

- Português do Brasil, com acentuação correta, em mensagens do programa, relatórios e documentação. Só o `README.en.md` é em inglês.
- Sem emoji. Sem travessão (o traço longo): use vírgula, dois-pontos ou parênteses.
- Um H1 por arquivo, links relativos válidos, datas absolutas (AAAA-MM-DD), UTF-8 sem BOM e fim de linha LF.
- Afirmações externas com fonte e link. Sem fonte, é opinião e deve ser escrita como opinião.
- Escreva de forma neutra ou em primeira pessoa, sem tom de resposta de assistente.

## DCO (Certificado de Origem do Desenvolvedor)

As contribuições **externas**, de quem não é o mantenedor, são certificadas pelo [Developer Certificate of Origin 1.1](https://developercertificate.org/). Não há CLA. Os commits do mantenedor não levam `Signed-off-by` ([ADR 0008](docs/adr/0008-escopo-do-dco.md)).

Para assinar, use `-s` em cada commit. Isso acrescenta ao final da mensagem uma linha com o nome e o e-mail configurados no Git:

```text
Signed-off-by: Nome Sobrenome <e-mail configurado no Git>
```

Esqueceu? Em um commit só: `git commit --amend -s --no-edit`. Em vários: `git rebase --signoff main`, e então `git push --force-with-lease` no **seu** branch de PR.

Só **humanos** assinam. Agentes de IA nunca adicionam `Signed-off-by`.

## IA

Pode usar IA, desde que uma pessoa responda pelo que enviar. Quem não é mantenedor divulga o uso na descrição do PR e nos formulários de issue. Evidência nunca pode ser inventada. O texto completo está na [AI_POLICY.md](AI_POLICY.md) e as instruções para agentes estão no [AGENTS.md](AGENTS.md).

## Rótulos

| Rótulo | Uso |
|---|---|
| `bug` | Erro no Contraprova |
| `resultado errado` | Decisão ou achado errado em projeto real |
| `melhoria` | Ideia ou melhoria |
| `docs` | Documentação em geral |
| `ci` | Workflows e verificações automáticas |
| `segurança` | Tema de segurança (vulnerabilidades vão pelo aviso privado) |
| `agentes` | Instruções e integrações para agentes de IA |
| `adr` | Registro de decisão relevante |
| `good first issue` | Para quem está aprendendo; não resolver com agentes nem com conteúdo majoritariamente de IA |
| `help wanted` | Ajuda externa é bem-vinda |
| `duplicada`, `inválida`, `não será feito`, `precisa de informação`, `revisão insuficiente` | Triagem |

A lista com cores e descrições está em [.github/labels.yml](.github/labels.yml).

## Mais

- [Código de Conduta](CODE_OF_CONDUCT.md)
- [Política de segurança](SECURITY.md)
- [Suporte](SUPPORT.md)
- [Governança](GOVERNANCE.md)
