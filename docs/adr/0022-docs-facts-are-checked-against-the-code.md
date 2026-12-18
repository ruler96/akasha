# 0022. Facts the docs state are checked against the code, and the sections they copy are generated

- Status: Accepted
- Date: 2026-12-18
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: the docs audit of 2026-12-18, where the README privacy section named one outbound service and the roadmap listed shipped features

## Context

The README, the connect-your-ai guide and the architecture page were written by hand, and they drifted: the privacy section said the only outbound call was the Jev verifier when the server also sends media and text to Workers AI and a Container, and the roadmap listed embeddings, relations and native intake after they shipped. Review caught none of it, because no check reads prose against code.

## Decision

- The external processors, with the data each receives, are declared once in `libs/core/src/external-processors.ts`. The README privacy list is generated from that declaration.
- The lists the docs copy from code (MCP tools, processors, export record kinds, media job statuses, limits, CLI usage) sit between `<!-- generated:<name> -->` markers. `pnpm docs:generate` rewrites them. No person edits them by hand.
- Facts that stay as prose are checked, not generated: the environment names in the configuration table, the CLI commands and flags, every internal link, and the decision record index with its statuses. `pnpm docs:check` fails on any of them.
- `pnpm docs:check` is a `docs` gate in every `pnpm verify`, and a step of the CI `checks` job.
- The agent step is the `docs-sweep` skill: it runs both commands and updates the prose the diff makes false, and the PR template asks for its table.
- A scheduled full audit, `.github/workflows/docs-audit.yml`, runs `docs-sweep` over the whole repository and opens a pull request. It is dispatch-only until the owner approves its cost.

## Alternatives considered

| Option | Pros | Cons | Why not |
| ------ | ---- | ---- | ------- |
| Prose only, with a reviewer checklist | Nothing to maintain | This is how the drift happened | Reviewers did not catch the privacy claim |
| An LLM audit on every pull request | Reads prose and code together | Costs money per PR, not deterministic, cannot block a merge by itself | The mechanical facts do not need a model; the model stays in the weekly audit |
| Generate all the docs from code | No drift by construction | The prose would become unreadable and lose the reasons | Only the lists are generated; the reasons stay written |

## Consequences

- A new tool, processor, limit, export kind or environment name changes a generated block or a checked table; the gate stays red until the docs say it.
- The generated lists have one owner: the enum or constant in code. A doc edit that contradicts it fails `docs:check`.
- ADRs remain historical: the facts check reads only the index and the status line, never the decision text.
- A new package needs no change to the checks: the links are checked in every document, and a new processor, tool, limit or environment name is checked once it is declared in code and the docs state it.

## Evidence

- Audit of 2026-12-18 on branch `docs/freshness-harness`: the privacy list, the roadmap, the ADR 0019 status, the broken `NNNN` placeholder links, and the missing `--marketplace` flag in the CLI guide, each fixed with its code reference in the pull request.
- `tools/docs-check/src/docs-facts.test.ts` fails on each of those when reintroduced; the mutation runs are recorded in `docs/features/docs-freshness-harness/test-plan.md`.

## Revisit when

- The documentation moves out of this repository or into a second language.
- The weekly audit costs more than the owner accepts, or `docs:check` needs a model to judge a statement.
