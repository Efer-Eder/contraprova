# Contraprova

[![MIT License](https://img.shields.io/badge/license-MIT-7377F0?style=flat-square)](LICENSE)
[![Status: experimental alpha](https://img.shields.io/badge/status-experimental%20alpha-orange?style=flat-square)](ROADMAP.md)

**Build with AI. Validate with evidence.**

> Never trust an AI just because it says your code works. Demand proof.

[Português](README.md) · [The product](docs/produto.md) · [Roadmap](ROADMAP.md) · [Engine](motor/README.md) · [Documentation](docs/README.md) · [Contributing](CONTRIBUTING.md) · [Project page (pt-BR)](https://efer.online/projeto/contraprova/)

<p align="center"><img src="docs/assets/demo-en.gif" alt="Terminal: the tests pass, but Contraprova introduces defects in a copy, none is detected and the decision is inconclusive; after real assertions, 5 of 5 defects are detected and the decision is approved" width="100%"></p>

*Real CLI output (in Portuguese) on a small project built from [motor/exemplos](motor/exemplos), filtered with `grep` to fit the screen. How it was made: [scripts/readme-gif](scripts/readme-gif/gerar_gif.py).*

The detailed documentation is written in Brazilian Portuguese (see [ADR 0001](docs/adr/0001-idioma-da-documentacao-e-dos-commits.md)). This README is an English version of [README.md](README.md). Commits and branches are in English.

Contraprova is an open source command-line tool that oversees the work of AI agents using real evidence. It investigates the project, runs real checks and issues a result that does not depend on what the agent says about its own work. It works with any agent (Claude Code, Codex, Cursor and others), because the CLI is independent of them.

I am a vibe coder: I use agents to build software and I do not master every area well enough to review the result by hand. I also do not want to blindly trust an AI that says it is done. Contraprova exists for that: to investigate, question conclusions, point out problems and demand evidence.

## Project status

**It is a CLI in an early version (alpha), experimental and at the local advisory level.** It recommends and prevents nothing. There is no npm package yet. It works today for Node.js, Python and Go projects (others via `--comando`, without measuring the effectiveness of the tests), and the analysis of tests and workflows is heuristic, so it can be wrong in both directions. Nothing here should be read as protection, a mature product, a deadline or a delivery promise.

## How to use it now

Requirement: Node.js 22 or newer. There is nothing to install. In the project folder, straight from GitHub:

```sh
npx --yes github:Efer-Eder/contraprova init
npx --yes github:Efer-Eder/contraprova check
```

`init` (or `iniciar`) investigates the project without running anything from it and writes `contraprova.json` with the test command and limits. Keep developing with your agent and, after each change, run `check` (or `verificar`). From a clone of this repository the equivalent is `node motor/bin/contraprova.js check <project-folder>`, and `--ajuda` lists every option.

There is no package on npm: this command downloads the code of this repository and runs it on your machine. Read it before running. By default there is no isolation: the code of the analyzed project runs with your permissions. With `--isolamento conteiner` it runs in a Docker or Podman container, on a copy, without network (a container is not a virtual machine: it reduces the risk, it is not a guarantee). Do not run it on a project you do not trust. The program, its messages and its report are in Brazilian Portuguese.

Full commands, exit codes, reports and limits are in [motor/README.md](motor/README.md) (Portuguese).

To let an agent write tests without loosening the existing ones, see the [guide](docs/guias/testes-escritos-por-agente.md) (Portuguese).

## What it does today

- detects the ecosystem (Node.js, Python or Go, each through an adapter) and the test command;
- inventories tests, skipped tests and test files with no recognizable assertion;
- runs the project tests for real and uses the result, instead of believing whoever says they passed;
- introduces simple defects into a temporary copy of the project, to see whether the tests notice (the original project is not changed);
- audits, heuristically, GitHub Actions workflows that may let failures pass;
- compares against an earlier version (`--base`) to find weakened tests and a weakened `contraprova.json`;
- points out signs of incomplete or simulated implementation ("not implemented" errors, empty functions, TODO, placeholder, mock and stub outside tests), always as a hypothesis to investigate;
- runs independent checks: a package that is imported but not declared, an imported name the installed package does not export, an agent claim contradicted by the facts, a relative import of a file that does not exist, `go build` and `go vet`, a README that cites a script, file or link that does not exist, an incomplete-implementation sign crossed with the proof and with the tests, a function that returns a hard-coded value, and executable acceptance criteria written in `contraprova.json` (a failing criterion blocks). Optionally, `--gerador` runs a command of yours that generates tests, treated only as a hypothesis, and `--consultar-registro` asks the npm registry whether a package exists;
- prepares the project with `init` and, with `--com-skill` or `--skill-claude`, installs the skill so the agent knows how to run the CLI;
- writes `relatorio.md` and `relatorio.json` to `.contraprova/` with the decision: approved, blocked or inconclusive. An internal engine error always results in inconclusive (fail safe).

The "approved" decision applies to what was executed: it means that, in what ran, no contrary evidence was found, and it is not a guarantee that there are no bugs. The approval rule is being tightened in this version (for example, the effectiveness of the tests is not yet required rigorously), so do not treat an "approved" from this version as reliable without reading the report. The order of work is in [ROADMAP.md](ROADMAP.md).

## What it does not do yet

- generating tests on its own (the `--gerador` hook hands that work to a command you choose);
- general detection of hard-coded data that only looks like it works (only the simple case of a function that ignores its parameters);
- detection of methods or parameters that do not exist (only missing packages and imports are checked);
- auditing of mocks that hide integration problems;
- authorized exception and protected mode;
- integration through MCP and hooks.

[ROADMAP.md](ROADMAP.md) orders these deliveries, and the status of each of the 25 responsibilities of the tool is in [docs/produto.md](docs/produto.md). Contraprova does not promise to eliminate all bugs or prevent all hallucinations: it reduces reliance on blind trust in agents, and approval rests on real evidence, not on a model's opinion. The current engine uses no AI model.

## Use with agents

The skill in [skills/contraprova/SKILL.md](skills/contraprova/SKILL.md) teaches an agent to run the CLI and explain the result. It is an integration, not the product: the core is the CLI. The intended flow: you ask for a feature, the agent implements it, Contraprova checks it, the problems go back to the agent, which fixes them, and Contraprova checks again before you receive the result with evidence.

The repository also works with the most common coding agents when you contribute to it. The tool matrix is in [docs/agentes/compatibilidade.md](docs/agentes/compatibilidade.md) (Portuguese), and the instructions for agents are in [AGENTS.md](AGENTS.md).

## Principles and decisions

The tool starts from the principle that nothing in the project is true merely because it exists: code, tests, coverage, documentation, CI and agent statements are claims to verify. A test existing does not prove it works, and a test passing does not prove it is effective. The 12 principles are in [docs/especificacao/principios.md](docs/especificacao/principios.md), the four decision states (approved, blocked, inconclusive, authorized exception) in [docs/especificacao/estados-de-decisao.md](docs/especificacao/estados-de-decisao.md), and the technical foundations in the [manifesto](docs/manifesto.md).

A local tool has no authority over an agent with administrative access to the same machine. That is why the current level is advisory and the CLI says so. Effective release blocking depends on external mechanisms (pipeline, rulesets, GitHub App), in authority levels planned in [RFC 0001](docs/rfcs/0001-formato-do-produto.md).

## Documentation map

| Where | What is there |
|---|---|
| [docs/produto.md](docs/produto.md) | Source of truth: what the product is, usage, responsibilities and scope. |
| [motor/](motor/README.md) | The CLI (alpha prototype): commands, decisions, limits. |
| [skills/](skills/contraprova/SKILL.md) | Skill for agents. |
| [ROADMAP.md](ROADMAP.md) | Deliveries, in approximate order. |
| [docs/manifesto.md](docs/manifesto.md) | Foundations and detailed technical requirements. |
| [docs/especificacao/](docs/especificacao/README.md) | Technical detail: principles, capabilities, criteria, states, threats, flow and glossary. |
| [docs/adr/](docs/adr/README.md) | Relevant decisions. |
| [docs/rfcs/](docs/rfcs/README.md) | Proposals, when they help document a complex decision. |
| [docs/README.md](docs/README.md) | Full index. |
| [PROGRESS.md](PROGRESS.md) | Real status and history. |

## How to take part

External contributions are welcome. The project has a single maintainer and decides quickly. The most useful thing now is to run the CLI on your own projects and report what it got right and wrong, open issues and fix documentation. The flow is in [CONTRIBUTING.md](CONTRIBUTING.md). External contributions are certified by DCO (`git commit -s`), and AI use in them follows the [AI_POLICY.md](AI_POLICY.md).

## About the name

The project started under the working name VibeGuard and was renamed Contraprova on 2026-11-27. "Contraprova" is Portuguese for a second, independent examination that confirms or overturns the first, which is the idea behind the project. The research is in [docs/pesquisa/nome-e-projetos-semelhantes.md](docs/pesquisa/nome-e-projetos-semelhantes.md) and the decision in [ADR 0004](docs/adr/0004-nome-do-projeto-contraprova.md). A trademark search is still pending.

## Security

To report a vulnerability, see [SECURITY.md](SECURITY.md). Remember that, by default, the CLI runs the code of the analyzed project without isolation (there is a container mode, `--isolamento conteiner`, which is not a virtual machine).

## License

[MIT](LICENSE), final ([ADR 0012](docs/adr/0012-licenca-mit.md)). Copyright (c) 2026 Efer Eder.
