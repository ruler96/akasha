# Test plan: Docs freshness harness

## The failing test first

- [ ] `libs/core/test/external-processors.test.ts` and `tools/docs-check/src/*.test.ts` committed before the implementation fail on the named assertions (stale generated blocks, broken links, undocumented flag `--marketplace`, missing processors block).

## Unit

- [ ] `markers.test.ts`: a stale block is rewritten; regeneration is idempotent; an unknown block name throws; an empty block is regenerated (see [the learning](../../learnings/2026-12-18-an-empty-generated-block-passes-the-staleness-check.md)).
- [ ] `documents.test.ts`: a missing link target is reported; code fences and external targets are ignored; placeholder targets are skipped; a missing section throws; flags are listed once.
- [ ] `decision-records.test.ts`: the status kind is read before an amendment note; index rows parse; a record without a status line throws.
- [ ] `external-processors.test.ts`: the TypeSafe host is `api.typesafe.ai`; the disclosure states 90,000 characters; every processor is disclosed.

## Gate level

- [ ] `pnpm docs:check` green on the implementation commit.
- [ ] `bash scripts/verify.test.sh` green: the `docs` gate is in every expectation.
- [ ] `bash scripts/verify.sh` green on the final commit.

## Mutation proofs

Each mutation is applied to the working tree, `pnpm docs:check` is run and must fail on the named test, and the change is restored.

- [ ] Add a fake `ExternalProcessor` value: the processors block is stale.
- [ ] Rename `MEDIA_MAX_BYTES` in its displayed row (edit the README limits row by hand): the limits block is stale.
- [ ] Remove the `--marketplace` mention from `docs/connect-your-ai.md`: the flags test names it.
- [ ] Add a `Tool` member without a docs mention: the tools block is stale.
- [ ] Add an environment name to `apps/server/src/env.d.ts` that the configuration table lacks: the configuration test fails.
- [ ] Change an ADR index status so it disagrees with the file: the status test names the number.
- [ ] Break a relative link in a README: the link test names the file and the target.

## Edge cases found during execution

- [ ] An empty generated block was skipped by the marker pattern (fixed; see the learning).

## Adversarial review

- [ ] A generated block that hides a stale claim in the prose beside it: the prose is still reviewed by `docs-sweep`, not by the check.

## Coverage honesty

The checks prove the facts they name. They do not judge prose, and they do not check the processors list against the call sites; the call-site coverage is the review.
