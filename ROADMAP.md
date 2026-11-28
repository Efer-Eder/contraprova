# Roadmap

Este roadmap ordena as entregas da CLI do Contraprova. Não tem datas nem números de versão prometidos. A ordem muda conforme os problemas concretos que aparecerem ao usar a ferramenta em projetos reais. O que a ferramenta é, e o estado de cada responsabilidade, está em [docs/produto.md](docs/produto.md).

Os números entre parênteses (R1 a R25) são as 25 responsabilidades listadas em [docs/produto.md](docs/produto.md). Um item só passa a "existe" nesse documento quando há código, teste e verificação reais, e a ferramenta continua dizendo que é alpha, de nível consultivo local.

## Agora: 0.1 utilizável

Objetivo: uma CLI que dê para usar em projetos reais de ponta a ponta.

- [x] Comandos `iniciar` (sinônimo `init`) e `verificar` com o sinônimo `check`: o primeiro investiga estrutura, tecnologias e configuração e prepara a fiscalização; o segundo executa as verificações (R1, R24).
- [x] Configuração por projeto em `contraprova.json` (comando de teste e limites), com enfraquecimento dela tratado como suspeita (R1, R19).
- [x] Sinais textuais de implementação vazia, não implementada ou simulada (R4, R5), como hipótese.
- [ ] Pastas ignoradas configuráveis e detecção de dados fixados artificialmente (R5).
- [ ] Relatório mais claro para quem não é especialista: o que foi investigado, o que foi executado, o que funciona, o que não, o que é só hipótese e o que não pôde rodar (R21, R22).
- [ ] Skill instalável no projeto, para o agente rodar a CLI e explicar o resultado (R23, R24).
- [ ] Publicação do pacote `contraprova` no npm, feita pelo mantenedor com a conta dele.
- [ ] Uso em projetos reais do mantenedor, com correção do que falhar.

Já existe, de forma parcial e heurística (veja [motor/README.md](motor/README.md)): execução real dos testes (R15), prova de eficácia por mutação simples (R16), inventário de testes e de testes ignorados (R9, R10, R11), auditoria de workflows (R19), comparação com `--base` (R11, R20), relatório JSON e Markdown (R21, R22) e decisões com falha segura.

## Depois

- [ ] Alucinação técnica: referências a imports, funções, parâmetros e APIs inexistentes (R6, R7).
- [ ] Inconsistência entre documentação e código (R8).
- [ ] Auditoria de mocks que escondem problemas reais de integração (R12).
- [ ] Geração de testes independentes a partir de requisitos e contratos, com IA opcional e sem fornecedor obrigatório; se o comportamento correto não for conhecido, declarar a incerteza (R13).
- [ ] Casos extremos e entradas inválidas (R14).
- [ ] Detecção mais ampla de bugs, regressões e problemas de segurança e integridade (R17, R18).
- [ ] Fluxo automatizado em que o agente corrige e o Contraprova verifica de novo, com limite de ciclos e proteção contra laço infinito (R23, R24).
- [ ] Histórico entre execuções (apoia R21).
- [ ] Mais ecossistemas além de Node.js e Python.

## Mais adiante

- [ ] Nível consultivo na esteira, com GitHub Actions (R19, R20).
- [ ] Nível protegido, com GitHub App ou ruleset, para bloqueio efetivo de publicação (R25), conforme os níveis de autoridade da [RFC 0001](docs/rfcs/0001-formato-do-produto.md).
- [ ] Isolamento da execução do código analisado.
- [ ] Exceção autorizada, com pessoa autorizada, justificativa, escopo e validade.
- [ ] Servidor MCP e integrações com IDEs.
- [ ] Executáveis por sistema operacional.

## Fora de escopo agora

SaaS, dashboards complexos, contas e autenticação, assinaturas, infraestrutura corporativa, marketplace de extensões, ecossistema gigante de plugins, governança comunitária complexa e qualquer funcionalidade que não ajude a fiscalizar código. A primeira versão não tenta resolver toda a engenharia de software.

## Pendências que não são entregas

- Busca do nome em bases de marcas (INPI e WIPO) e de domínios, tarefa do mantenedor que não bloqueia o desenvolvimento.
- Metas numéricas dos indicadores da seção 25 do manifesto: nenhuma será definida antes de experimentos ([PA-11](docs/perguntas-em-aberto.md)).

> A CLI atual é de nível consultivo local e não será anunciada como proteção inviolável. Quando existir o nível protegido, ele dirá o que consegue e o que não consegue impedir, e qual nível está ativo.
