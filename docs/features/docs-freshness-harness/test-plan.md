# Test plan: Docs freshness harness

## The failing test first

- [x] Red: commit `d459ae4` holds the tests with the docs of `f330ced`. Run there (`vitest run` in `tools/docs-check`): 8 failing tests, all on the named assertions: the processors, tools, export record kinds, media job statuses and limits blocks, the links test (placeholder and skill links), the undocumented `--marketplace` flag, the environment names. Evidence: the run log of the red state.

## Unit

- [x] `markers.test.ts`: a stale block is rewritten; regeneration is idempotent; an unknown block name throws; an empty block is regenerated (see [the learning](../../learnings/2026-12-18-an-empty-generated-block-passes-the-staleness-check.md)).
- [x] `documents.test.ts`: a missing link target is reported; code fences and external targets are ignored; placeholder targets are skipped; a missing section throws; flags are listed once.
- [x] `decision-records.test.ts`: the status kind is read before an amendment note; index rows parse; a record without a status line throws.
- [x] `external-processors.test.ts`: the TypeSafe host is `api.typesafe.ai`; the disclosure states 90,000 characters; every processor is disclosed.

## Gate level

- [x] `pnpm docs:check` green on the CLI reference commit: 4 files, 38 tests (34 before the anchor, layout and CLI reference checks).
- [x] `bash scripts/verify.test.sh` green on `d03a525`: the `docs` gate is in every expectation.
- [x] `bash scripts/verify.sh all` green on `4bd674e`: 8 gates, exit 0. The unit gate prints two `Network connection lost` lines from `apps/server` tests; the gate still passes.

## Mutation proofs

Each mutation is applied to the working tree, `pnpm docs:check` is run and must fail on the named test, and the change is restored.

- [x] Change the TypeSafe disclosure wording in `libs/core/src/external-processors.ts`: red on the processors block (`match what the code renders today`).
- [x] Hand-edit a line of a generated block (the README TypeSafe line): red on the same stale-block test.
- [x] Add `--nope` to the move usage in `tools/cli/src/constants.ts`: red on `documents every flag the usage text declares`.
- [x] Delete the `akasha whoami` command text from `docs/connect-your-ai.md`: red on `documents the whoami command`.
- [x] Rename the `Search` value in `libs/core/src/tool.ts` to `search_all`: red on the tools block (stale).
- [x] Add `Probe` to `ExportRecordKind` in `libs/core/src/export-records.ts`: red on the stale block.
- [x] Edit the `All 40 tools` line in `docs/connect-your-ai.md` by hand to say 41: red on the stale block.
- [x] Add `SECRET_NEW?: string;` to `apps/server/src/env.d.ts`: red on `documents exactly the environment names the server declares`.
- [x] Change the index status of a record in `docs/adr/README.md` to `Proposed` where the file says `Accepted`: red on `states for each record the status its file states`.
- [x] Add `[broken](docs/does-not-exist.md)` to the README: red on `resolve to files that exist`.
- [x] Remove the `<!-- generated:processors -->` marker pair from the README: red on `keeps the processors block in README.md`.
- [x] Rename the `## Configuration` heading in `docs/architecture.md`: red on the internal link check and on the anchor test (`#configuration` no longer resolves).
- [x] Rename a package in the `AGENTS.md` layout (`@akasha/cli` to `@akasha/cli-tool`): red on `names every workspace package`.
- [x] Add `[--nope]` to the import usage in `tools/cli/src/constants.ts`: red on the generated `cli-usage` block, and on `documents every flag the usage text declares`.

## Edge cases found during execution

- [x] An empty generated block was skipped by the marker pattern (fixed; see the learning; `markers.test.ts` covers the empty body).

## Adversarial review

- [x] A generated block that hides a stale claim in the prose beside it: the prose is still reviewed by `docs-sweep`, not by the check; this is the reason `docs-sweep` stays in every PR.

## Coverage honesty

The checks prove the facts they name. They do not judge prose, and they do not check the processors list against the call sites; the call-site coverage is the review.
