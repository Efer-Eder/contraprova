# Progresso

## 2026-11-28: nova metodologia e nova direção

### O que mudou

- Metodologia de mantenedor único (ADR 0010): sem períodos de espera, consulta pública nem aprovação comunitária. A decisão do mantenedor basta, RFC é opcional e ADR fica para decisão relevante e difícil de reverter. O rigor técnico não muda: `main` protegida, PR com checks verdes, nada inventado, separação entre verificado e não verificado.
- Direção do produto (ADR 0011): o Contraprova é uma CLI independente de agentes, e a CLI é o produto principal. Skill, MCP, hooks e integrações complementam. A RFC 0001 foi aceita com mudança: a tese de camadas e os três níveis de autoridade ficam, e a ordem passa a ser CLI utilizável primeiro. Os PA-01 a PA-08, PA-13 a PA-15 foram decididos.
- Licença MIT definitiva (ADR 0012), sem revisão pendente. O DCO segue como no ADR 0008.
- A documentação foi consolidada em torno de `docs/produto.md`. README, ROADMAP (agora por entregas da CLI), CHANGELOG e o mapa de `docs/` foram reescritos. O texto de especificação segue valendo como detalhamento técnico.

### Estado real

- Existe e funciona, em versão 0.0.1 alpha: a CLI em `motor/` com `investigar`, `verificar`, `provar`, `esteira` e `comparar`, e a skill em `skills/contraprova/`. Nível consultivo local, sem pacote no npm, Node.js 22 ou mais novo, sem dependências.
- Em implementação, ainda não mesclados: `iniciar`/`init` e o sinônimo `check`.
- Não existe: geração de testes independentes, detecção de alucinação e de placeholders, inconsistência entre documentação e código, auditoria de mocks, configuração por projeto, exceção autorizada, isolamento, modo protegido, MCP e hooks.

### Verificado

- Em 2026-11-27, no Windows 11 com Node 24: `npm test` com 77 testes e 0 falhas. A CI do PR 7 ficou verde em Ubuntu e Windows com Node 22 e 24.
- Em 2026-11-28: `npx --yes github:Efer-Eder/contraprova verificar . --mutantes 3` a partir da `main`, fora do repositório, deu inconclusivo em `teste-fraco` (saída 2) e aprovado em `correto` (saída 0).
- A documentação desta rodada passou por lint de Markdown e por busca de travessão e emoji, rodados localmente (veja o PR).

### Não verificado

- A CLI em projetos reais de terceiros, em macOS, e em Python além de um exemplo com `unittest`.
- A busca do nome em bases de marcas e de domínios segue pendente.
- A eficácia dos testes do próprio motor sobre o repositório inteiro (a prova completa é lenta e não foi rodada nesta rodada).

### Próximo passo

Entregar o 0.1 utilizável (veja o [ROADMAP.md](ROADMAP.md)): `iniciar` e `check`, configuração por projeto, detecção de placeholders, relatório mais claro e publicação no npm.

## Histórico resumido

- **2026-11-28:** página pública atualizada para descrever o protótipo, com a seção "Experimente o protótipo". `motor/README.md` ajustado após o teste do `npx` a partir da `main`.
- **2026-11-27, protótipo (PR 7):** protótipo executável do motor mesclado na `main` com os checks verdes (ADR 0009, que substituiu o ADR 0005). Comandos `investigar`, `verificar`, `provar`, `esteira` e `comparar`, workflow `motor.yml` em Ubuntu e Windows, Node 22 e 24.
- **2026-11-27, escopo do DCO (PR 4):** o DCO é exigido das contribuições externas, não dos commits do mantenedor (ADR 0008).
- **2026-11-27, página pública (PRs 2 e 3):** página estática publicada em `https://efer.online/projeto/contraprova/`, com scripts de publicação em `deploy/` e links nos READMEs.
- **2026-11-27, repositório público:** criado em `github.com/Efer-Eder/contraprova`, com ruleset "Proteger main" (PR obrigatório e os 5 checks: `markdownlint`, `links`, `estilo`, `adaptadores`, `gitleaks`), relato privado de vulnerabilidades, Discussions e rótulos. Três URLs foram excluídas da verificação de links em `lychee.toml` por 504 persistente só na CI, e não se verificou depois se continuam no ar.
- **2026-11-27, base do repositório:** manifesto, especificação, ADRs 0000 a 0007, política de IA, governança, instruções para agentes (`AGENTS.md` como fonte única), nome Contraprova no lugar de VibeGuard (ADR 0004). Código de conduta: Contributor Covenant 2.1 em pt-BR, baixado em 2026-11-27.
