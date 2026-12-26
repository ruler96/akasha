# HARNESS — how work happens in this repo

**Placement rule.** An imperative about *how to work* belongs here. A fact that *describes the system* belongs in `.claude/rules/<domain>.md` once the product has one. A *decision* and its alternatives belong in `docs/adr/`. A *trap* belongs in `docs/learnings/`. A rule cites files that exist today; when code moves, its rule changes in the same commit.

```
AGENTS.md            facts and conventions, pointers to this file          (CLAUDE.md, GEMINI.md link here)
.claude/HARNESS.md   this file: the process
.agents/roles/       agent role bodies (one source for .claude/agents and .codex/agents)
.agents/skills/      skills: vendored superpowers subset + feature, adr, learning, verify, docs-sweep, open-pr, deploy
.agents/hooks/       hook scripts (one source for .claude/settings.json and .codex/hooks.json)
docs/features/<slug> spec.md + plan.md + test-plan.md for every feature or fix
docs/adr/            decisions            docs/learnings/   dated traps            docs/runbooks/   hand procedures
scripts/verify.sh    the local gate; scripts/verify-gates.tsv maps paths to gates
```

The process is tool-agnostic: Claude Code, Codex and any agent that reads `AGENTS.md` follow the same phases; only the mechanics of spawning sub-agents differ ([ADR 0001](../docs/adr/0001-harness-single-source-in-agents.md)).

## 0. Invariants

1. Nothing is built before the owner and the agent agree on the design, in writing, in the spec.
2. Every feature **and every fix** gets `docs/features/<slug>/` with `spec.md`, `plan.md` and `test-plan.md`. A fix's spec may be ten lines. The docs lane (section 1) is the one exception: `spec.md` alone.
3. Executing the test plan is the priority. The agent that builds never runs it: the tester is a different sub-agent with a fresh context. A behaviour-preserving refactor, a tooling change and the docs lane are proven by the reviewer and `pnpm verify`.
4. Every PR is reviewed by a reviewer sub-agent before it opens, and by a security-reviewer unless it is in the docs lane.
5. Every decision with alternatives becomes an ADR before the code that depends on it.
6. **Privacy first.** akasha stores intimate data. A change to authentication, owner isolation or storage is 🔴: ADR, security review, human checklist. Isolation between owners is never traded for speed.
7. Everything in the repo is in English. Tests are mandatory. No `sleep`, no `?? default`, no comments other than `// NB ADR NNNN:` pointers (`AGENTS.md` → Code conventions).
8. Every PR states its merge sensitivity. A sensitive PR also states its blast radius and ends with a checklist a human runs before merging.
9. The agent repairs its own machine before it works, and never works with a blocking hook off. `.agents/hooks/doctor.sh` is the only list of the tools the harness needs; it reports, and the agent asks before installing.

## 1. Agree

Start with the `brainstorming` skill, always, for features and fixes alike. One question at a time; options with trade-offs and a recommendation; **the owner decides**. Agreement is reached when the owner approves the written `spec.md`; "sounds good" in chat approves writing the spec, not building.

| Tier | Example | Spec depth |
|---|---|---|
| 🟢 small | copy, one-file fix, a flag | problem, change, test list |
| 🟡 medium | new MCP tool, schema change, new rule | + data flow, failure modes |
| 🔴 structural | authentication, owner isolation, storage, OAuth grants, passkeys, invites, deploy | + ADR, alternatives, rollback, spike if an assumption is unproven |

A spike's code is never committed: it runs in a scratch worktree and its answer lands in the feature folder and the ADR. When in doubt, take the heavier tier. Hidden complexity found mid-task upgrades the tier: stop, say so, step up.

**Docs lane.** A change whose `pnpm verify --plan` class is `docs`, and that no person or agent follows step by step, may take it: a ten-line `spec.md` that says `**Lane:** docs`, no plan, test plan or tester, one reviewer on the mid model, no security reviewer. Runbooks are followed step by step, so they never take it.

## 2. Record

A decision with alternatives → `adr` skill → `docs/adr/NNNN-<slug>.md` (template in `docs/adr/_template.md`), before the dependent code exists. Supersede, never rewrite. Link the ADR from the spec.

## 3. Plan

`feature` skill → copies `docs/features/_template/` to `docs/features/<slug>/`.

- `spec.md`: the agreed design: goals, non-goals, data flow, interfaces, failure handling, open questions with the owner's answer.
- `plan.md`: written with the `writing-plans` skill. Steps in `- [ ]` boxes, **all empty when authored**. Disjoint file ownership per developer sub-agent. A failure-modes table: step, what breaks, the concrete signal, how to back out.
- `test-plan.md`: written *before* building. Unit, request-level, isolation and edge cases; every edge case its own checkbox with the input and the exact expected outcome.

Both plans are reviewed by a sub-agent before building (`reviewer` role, lens: "what is missing or ambiguous").

## 4. Build

- Work on a `feat/`, `fix/`, `docs/` or `chore/` branch, never on `main`.
- `developer` sub-agents implement, each owning disjoint paths named in the plan, and tick their own steps.
- `test-driven-development` skill: failing test first, confirm it fails for the right reason, minimal code, green, refactor. **Commit the failing test on its own before the implementation commit** so the tester can prove red-first from `git log`. The red commit may add a stub that throws `<name> is not implemented`. A test that is green when it lands is a **pin**, labelled so.
- Prettier is enforced by the `format` gate: run `pnpm exec prettier --write <staged files>` before every commit.
- Developers run unit tests and typecheck for their loop; they never run `test-plan.md` and never declare the feature works. When done, a developer writes `docs/features/<slug>/tester-briefing.md`.
- Stuck after three honest attempts → `systematic-debugging`, then escalate to the owner with evidence.
- **Nothing temporary reaches `main`.** Spikes, prototypes, notes and scratch folders live in the scratchpad or a throwaway worktree.
- **Docs move with the code.** A change that makes a README or the `AGENTS.md` layout wrong updates it in the same commit. Every branch runs `docs-sweep` before its PR. Facts the docs state about the code are checked by `pnpm docs:check` in every `pnpm verify` and in CI; the sections it owns are rewritten from the code by `pnpm docs:generate`, never by hand.
- **Parallel lanes.** One developer per file set, one worktree per lane; a developer that must touch a sibling's file asks the lead. Lanes commit and never push; the lead merges them, by merge never rebase.

## 5. Prove

- A `tester` sub-agent with a fresh context executes `test-plan.md` and ticks boxes with evidence (commit hash, log path, counts).
- For every change that touches storage, auth, roles or tools, the tester proves isolation: owner A against owner B's data by id, search, timeline and tool; and a role against a domain or sensitivity it must not read.
- A change that folds or deletes tests is proven with mutation checks: break the behaviour the dropped test covered, confirm a surviving test goes red, restore.
- Any bug found returns to Build. The tester never fixes product code.
- `verification-before-completion` before anything is called done: run it, read the output, then claim it.

## 6. Review

- A `reviewer` sub-agent, fresh and read-only, reviews the diff: agreement with the spec, conventions, correctness, security, performance, tests, refutation of the three riskiest claims, blast radius. Output: numbered findings `CRITICAL | IMPORTANT | MINOR` with file:line, then `Merge sensitivity: LOW | MEDIUM | HIGH` and `Ship-ready? YES | NO | WITH RESERVATIONS`.
- The reviewer checks that no adapter holds a decision: retry, backoff, circuit, error classification or any policy belongs in a decorator over the port outside `adapters/`, and the adapter does only I/O (AGENTS.md rule X).
- A `security-reviewer`, fresh and read-only, attacks the same diff: OAuth and sessions, owner isolation, roles and sensitivity, passkeys and invites, secrets and memory in logs, supply chain. Verdict `CLEAR | FINDINGS | NOT APPLICABLE`; a `CRITICAL` or `IMPORTANT` finding goes back to Build.
- Findings are delivered in chat and fixed before the PR. Reviewers never post to GitHub.

## 7. Ship

`/open-pr` runs the gates in order and stops at the first failure: `/verify`; test plan ticked with evidence (skipped in the docs lane); reviewer `YES`; security `CLEAR` or `NOT APPLICABLE`; the data flow section; learnings and `docs-sweep` with `pnpm docs:check` green; ADRs recorded; merge sensitivity. Then a Conventional Commit, push and `gh pr create` with `.github/pull_request_template.md`.

**The hosted `verify` run is the merge gate.** `verify.yml` runs on every pull request to `main`, filtered by path, and its `ci-ok` check passes when every job succeeded or was skipped. Before the merge, merge `origin/main` into the branch (never rebase), wait for `ci-ok` on the head, and merge on green; a red run goes back to Build. If `gh pr checks` reports no checks, read `gh pr view <n> --json mergeable,mergeStateStatus` first: a pull request with merge conflicts gets no `pull_request` run, so merge `origin/main`, resolve, and push.

**Status.** `spec.md` carries one status line and `docs/features/README.md` one row per folder with the same status: `Draft` when the `feature` skill scaffolds it, `Approved` when the owner approves the spec, `Building` at the first commit, `In review` when `/open-pr` opens the PR, `Shipped <date>` written on the branch right before the merge, never in a follow-up PR.

**Sensitive PRs.** A PR is sensitive when its tier is 🟡 or 🔴, or when the diff touches OAuth tokens, owner isolation, MCP tool authorization, passkeys, invites, storage, schema or migrations, deploy files, data deletion or secrets handling. The reviewer decides `LOW | MEDIUM | HIGH`; MEDIUM or HIGH means sensitive and the PR carries a **Blast radius** section and ends with a **Human checklist**: one concrete box per check a person runs before merging. The agent writes the checklist, never ticks it, and never lowers the reviewer's verdict.

## 8. Learn

`learning` skill → `docs/learnings/YYYY-MM-DD-<slug>.md`: a title stated as the symptom, `Date`, `Inspired by`, `Revisited` lines, then `Signal`, `Cause`, `Do`, `Anchor`. Write one when diagnosis took more than fifteen minutes, a failure the failure-modes table did not predict, a doc or vendor API contradicted reality, or a hook surprised you. Revisit every learning a change touches. Promote in the same change: a system fact → `rules/`, a process → this file, a mechanical check → a hook, a procedure → a skill. `docs/learnings/README.md` indexes by area.

## 9. Agents

Role bodies live in `.agents/roles/<role>.md`. Claude Code reads the thin wrappers in `.claude/agents/`; Codex reads `.codex/agents/*.toml`.

| Role | Context | Owns | Never |
|---|---|---|---|
| `researcher` | read-only | reusable code, affected files, patterns, risks | writes code |
| `developer` | writes | disjoint paths named in the plan, unit tests, tester briefing | runs the test plan, claims it works |
| `tester` | fresh | executes `test-plan.md`, isolation checks, evidence, edge-case hunting | fixes product code |
| `reviewer` | fresh, read-only | conventions, correctness, refutation, verdict | posts to GitHub |
| `security-reviewer` | fresh, read-only | attacks the diff: tokens, isolation, roles, passkeys, secrets, supply chain | posts to GitHub, fixes code |

Routing: bulk reading and sweeps → cheapest model; implementing a decided design → mid model; architecture, security review, "is this right" → strongest model. Tasks that fit in three tool calls run inline.

## 10. Skills and commands

| Name | Kind | Use |
|---|---|---|
| `brainstorming`, `writing-plans`, `executing-plans`, `subagent-driven-development`, `test-driven-development`, `systematic-debugging`, `verification-before-completion` | vendored (superpowers 6.4.1, MIT) | the build loop |
| `feature` | skill | scaffolds `docs/features/<slug>/` |
| `adr` | skill | scaffolds a numbered ADR |
| `learning` | skill | records or revisits a learning |
| `/verify` | skill | `pnpm verify`: what the diff can break, once per commit |
| `/docs-sweep` | skill | runs `pnpm docs:check`, maps the diff to every uncompiled document and writes the PR's `## Docs sweep` table; `/docs-sweep all` audits every surface (the scheduled audit) |
| `/open-pr` | skill | the Ship gates, then the PR |
| `/deploy` | skill | the one way an agent deploys, only when the owner asks ([deploy runbook](../docs/runbooks/deploy.md)) |

Claude Code invokes a skill as `/<name>` with `$ARGUMENTS`; Codex as `$<name>` followed by the arguments.

## 11. Autonomy contract

**Decide alone:** file names inside the agreed layout, test names, internal helper shapes, the order of plan steps, which sub-agent model to use.
**Ask first:** anything in the spec, dependencies added, installing a tool, schema changes, deleting data, commits and pushes, anything that costs money (LLM runs, deploys).
**Never:** edit `.env*`, `git add -A`, `--no-verify`, commit on `main`, run anything against Cloudflare (the one exception is the owner-approved Workers AI allowance in `AGENTS.md` → Commits and branches), post review findings to GitHub, mark a test-plan box without evidence, tick a human checklist box, lower a reviewer's merge sensitivity, call something done without running it.

## 12. Enforcement

| Hook | Event | Effect |
|---|---|---|
| `guard-secrets.sh` | PreToolUse Edit/Write, Bash | blocks edits to `.env*` except `*.example`, and shell commands that name such a file unless they are one plain read |
| `guard-git-add-all.sh` | PreToolUse Bash | blocks `git add -A`, `git add .`, `--no-verify` |
| `guard-busy-wait.sh` | PreToolUse Bash | blocks any mention of `/dev/zero` and a `while`/`until` loop with no blocking wait (`--watch`, `gh run watch`, `wait`, `tail -f`, `inotifywait`, `fswatch`); a `while read` loop fed by a redirect or a pipe is allowed; a busy-wait burns the CPU |
| `guard-architecture.sh` | PreToolUse Bash | before `git commit`, runs `pnpm --filter @akasha/architecture test` and blocks the commit when it fails; CI `architecture` stays the final guard |
| `check-architecture.sh` | PostToolUse Edit/Write/MultiEdit/Bash; Stop | when the uncommitted changes under `libs/`, `apps/`, `tools/`, `docs/adr/` or the root `package.json` and lockfile (tracked and untracked) differ from the last green run at this `HEAD`, runs `pnpm --filter @akasha/architecture test` and blocks when it fails; the green state is cached in the git dir and is guarded from Bash writes, so unchanged work costs nothing |
| `.githooks/pre-commit` | git pre-commit, set by `pnpm install` through `core.hooksPath` (only in a checkout that has `.githooks/pre-commit`) | runs the architecture gate and `pnpm dead-code` on the working tree and `gitleaks git --staged --redact` on the staged files; blocks the commit when one fails, and blocks with the install command when gitleaks is missing |
| `guard-verify-records.sh` | PreToolUse Bash, Edit/Write | blocks writing records of green commits by hand; only `scripts/verify.sh` writes them |
| `doctor.sh` | SessionStart; `/verify` gate 0; CI `checks` | one line per tool the harness needs (`ok`, `missing` or `skipped`, required or optional, what is lost, the `fix:`); exit 1 when a required tool is missing |
| `warn-conventions.sh` | PostToolUse Edit/Write | warns on `?? `, `.js'` imports, `sleep`, comments other than `// NB ADR NNNN:`, `else {` in `.ts`/`.tsx` |
| `remind-docs.sh` | Stop | names the nearest README and rule files that describe uncommitted changes, once until the next commit |
| `docs` gate (`pnpm docs:check`) | every `pnpm verify`; CI `checks` | fails on a stale generated section, a broken internal link, a decision record missing from the index or with another status, an environment name or CLI command or flag the docs do not state |

The scripts live in `.agents/hooks/` and read the tool input from stdin in the shape both tools send. `pnpm test:hooks` runs `.agents/hooks/hooks.test.sh` against both shapes; the `hooks` gate also runs `scripts/verify.test.sh`, which pins the map from paths to gates and the records of green commits. The `security` job of `verify.yml` audits production dependencies at `high` and scans every commit with a checksum-pinned gitleaks, after `.github/scripts/secret-rules-probe.sh` proves the rules fire.

The pre-commit hook gates the staged files for secrets only. The architecture and dead-code gates read the working tree, so an unstaged fix can pass the hook while the commit holds the broken version; CI `architecture` and `checks` run on the pushed commit and catch it. This is accepted.

Only unambiguous rules block. Judgment calls warn. `remind-docs.sh` is the one judgment hook that blocks, because a warning at Stop never reaches the model; the agent may answer that nothing applies.

The scheduled documentation audit, `.github/workflows/docs-audit.yml`, runs `/docs-sweep all` and opens a pull request. It is dispatch-only: its weekly schedule stays commented out until the owner approves the cost and the `ANTHROPIC_API_KEY` repository secret exists.
