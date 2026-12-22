---
name: docs-sweep
description: Uncompiled-artifact gate — regenerates the code-derived sections of the docs, finds every document that describes what the branch changed, updates each one in the same branch or states why it still holds, and prints the sweep table for the PR body. Run before every /open-pr, after any change the owner or an agent can see, and whenever the owner says "update the docs".
argument-hint: [<base ref> | all]
allowed-tools: Bash(git:*), Bash(rg:*), Bash(ls:*), Bash(pnpm:*), Read, Edit, Write, Agent
---

Nothing below is compiled, so no test catches it going stale: this sweep does, and `pnpm docs:check` catches the facts that can be checked mechanically. Base: the first token of `$ARGUMENTS`, else `origin/main` after `git fetch origin`. The changed paths are `git diff --name-only <base>...HEAD` plus the uncommitted ones. Every branch runs it, the docs lane and tooling changes included, and every PR carries its table.

`all` as the argument reads every surface in section 1 in full, not only the diff: the scheduled audit (`.github/workflows/docs-audit.yml`) runs it that way.

## 0. Mechanical facts first

Run `pnpm docs:generate` once: it rewrites every `<!-- generated:<name> -->` block from the code (the processors list in the README, the tools, the limits, the record kinds and the job statuses). It never edits prose. Then run `pnpm docs:check`: it fails on a stale block, a broken internal link, a decision record missing from the index or with a different status, and an environment name or CLI command or flag that the docs do not state. Fix each failure it names in the same branch.

## 1. Map each changed path to the surfaces that describe it

| Surface | Lives in | Affected when the diff changes |
|---|---|---|
| Package READMEs | the nearest `README.md` of each path | a package's purpose, or a folder it links |
| Agent guide | `AGENTS.md` (Layout, Code conventions), `.claude/HARNESS.md`, `.agents/skills/`, `.agents/roles/` | a root entry, an app or library, a convention, a process step, a skill or a role |
| Architecture | `docs/architecture.md`, `docs/benchmarks.md` | the data flow, the tools, the storage, the roles, the benchmark numbers |
| Runbooks | `docs/runbooks/` | a setup, deploy, invite or open-source step, a command, a variable, an expected output |
| ADRs | `docs/adr/` | a decision the diff contradicts: write a new ADR that supersedes it, never edit the old one |
| Environment | `.env.example` | a variable the code reads |
| Generated sections | the blocks between `<!-- generated:<name> -->` markers | a fact the generator reads (`libs/core`, `tools/cli/src/constants.ts`, `apps/server/src/env.d.ts`); run `pnpm docs:generate` |
| External processors | `libs/processors/src/external-processors.ts`, the README Privacy section | a service the server or the CLI sends bytes or text to |

For each surface, `rg` the old wording, the old identifiers, commands and routes the diff renamed or removed. A hit that is now false is affected even when no row above names it.

## 2. Update every affected surface in this branch

A surface that cannot change in this branch (its feature is not merged yet) is named in the table with the branch or PR that will change it. "Later" without a named owner is a failure.

## 3. Prove it and report

Run `/verify`, then print this table and paste it into the PR body under `## Docs sweep`; `/open-pr` gate 5 stops without it:

```
| Surface | Affected | Action |
|---|---|---|
| <surface> | yes / no | <paths updated> / <one line on why it still holds> |
```

Every row of the map appears once. A `yes` row names the paths it changed; a `no` row says why the diff leaves it true. The sweep fails while any affected surface is neither updated nor assigned to a named branch or PR.

The scheduled audit opens its pull request with the workflow token, which does not start `verify.yml`: a person pushes to that branch or re-opens the pull request to start its checks.
