# Docs freshness harness

**Status:** Building
**Tier:** 🟡
**Owner approval:** the owner's brief, relayed by the team lead on 2026-12-18: a harness that revisits and updates the docs by itself
**ADRs:** [0022](../../adr/0022-docs-facts-are-checked-against-the-code.md)
**Not changing:** the MCP tools, the schema and the authorization; the outbound behaviour is only declared, not altered

## Problem

The privacy section said the only outbound call was the Jev verifier, and the roadmap listed shipped features as future. Both were true when written and false a few weeks later, and nothing in the gate read prose against code.

## Goals

- One declaration in code for each external processor and the data it receives, and the README privacy list generated from it.
- The lists the docs copy from code (tools, processors, record kinds, job statuses, limits, CLI usage) generated between markers, and a check that fails when a generated block is stale.
- Checks, run in every `pnpm verify` and in CI, that the environment names, CLI commands and flags, internal links and decision record index agree with the code and the files.
- An agent step in the PR flow (`docs-sweep`) that reads the diff, runs those checks and updates the prose the diff made false.
- A weekly full audit, written and dispatch-only, that opens a pull request once the owner approves its cost.

## Non-goals

- Generating prose. Reasons and trade-offs stay written by a person.
- Rewriting an accepted ADR's decision. Amendments are status notes.
- Enabling the weekly schedule or the `ANTHROPIC_API_KEY` secret. Both wait for the owner.

## Design

- `libs/core/src/external-processors.ts` declares `ExternalProcessor` and `EXTERNAL_PROCESSOR_DISCLOSURES`, built from the shared constants (the verifier character limit, the verifier URL).
- `tools/docs-check` (`@akasha/docs-check`) holds the renderers for the generated blocks, the marker parser, the link and decision-record checks and the generator. `pnpm docs:generate` rewrites the blocks; `pnpm docs:check` runs its tests, which fail on drift.
- `scripts/verify.sh` gains the `docs` gate, run on every change; `.github/workflows/verify.yml` runs `pnpm docs:check` in the `checks` job.
- `.agents/skills/docs-sweep` runs both commands first, and takes `all` for the audit. The PR template asks for its table.
- `.github/workflows/docs-audit.yml` runs `/docs-sweep all` through `anthropics/claude-code-action` and opens a pull request. Dispatch only; the schedule is commented.

## Failure modes

- A generated block edited by hand: `docs:check` names the file; `docs:generate` restores it.
- A new environment name without a line in the configuration table: the environment check names it.
- A decision record whose index row says another status: the index check names the number.
- The audit workflow runs without the secret: the action step fails before any change is made.

## Open questions → answers

- Where do the CLI commands live? In `docs/cli.md`: the usage text is generated into it, and every command and flag is checked against it. The guide `docs/connect-your-ai.md` links there instead of repeating the reference.
- Does the audit push to `main`? No. It opens a pull request, and a person merges it.
