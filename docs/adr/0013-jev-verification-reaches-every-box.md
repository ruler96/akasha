# 0013. Jev verification reaches every box, and stored sources can be verified later

- Status: Accepted
- Date: 2026-12-17
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [ADR 0003](0003-jev-flags-never-changes-data-the-floor-only-rises.md), [ADR 0010](0010-import-provenance-and-media-in-r2.md)

## Context

[ADR 0010](0010-import-provenance-and-media-in-r2.md) kept the text of a restricted box away from the Jev verifier, even when the caller asked for `verify`, as a precaution. The owner has reviewed it and chose to send the text of restricted boxes to TypeSafe Jev as well: restricted boxes hold the notes the verifier flags are most useful for, and the verifier only ever adds divergence flags, it never changes data or lowers the floor ([ADR 0003](0003-jev-flags-never-changes-data-the-floor-only-rises.md)). Restricted boxes were imported without verification, so they need a way to be verified after the fact.

## Decision

- There is no per-box switch. Intake (`remember` and `import_sources`) runs Jev whenever the caller asks (`verify`; `remember` always asks), in every box, restricted included. The rule of ADR 0010 "a restricted box never reaches the verifier" is superseded.
- What leaves Cloudflare: the source text (at most the first 90,000 characters) in one HTTPS request to TypeSafe System One, authenticated by the owner's TypeSafe key held as a Worker secret, together with the fixed Jev question set. Titles, box names, entity names and facts are not sent. If no key is configured, nothing is sent and the source is recorded as unavailable.
- A source is verified once Jev has answered for it. The mark is the table `source_verification (source_id, verified_at)`, Durable Object schema version 7, appended to `SCHEMA_MIGRATIONS`. It is empty after the migration: no stored source is assumed verified, because the schema never recorded who asked. It is not exported, so a restore leaves sources unverified until the owner runs the command below. `forget` deletes the mark.
- The owner-only tool `verify_sources` takes `maxSources` (1 to 20), optional `boxSlug`, `sourceIds` (at most 50), `cursor` and `dryRun`. It reads current, unverified sources in id order after the cursor, sends each text to Jev, appends the verifier divergences to the source, raises `injection_suspected` when Jev says so, writes the mark and one audit row per source. A source Jev cannot answer for stays unverified and is retried by a later run. Calling it again after a full run finds nothing left, so it is idempotent. `nextCursor` is set when the page was full. `dryRun` writes nothing and returns the count and the cost estimate of that page. A connection limited to some boxes refuses it like every other account-wide owner tool.
- `akasha verify --box <slug> [--dry-run]` loops `verify_sources` by cursor until `nextCursor` is null, waiting out HTTP 429 with the existing backoff, and prints the totals; the dry run prints the number of sources and the estimated cost without sending anything.

## Alternatives considered

| Option | Pros | Cons | Why not |
| ------ | ---- | ---- | ------- |
| A per-box `verificationAllowed` flag | The owner chooses box by box | A second privacy switch beside `restricted`, a schema backfill and a tool | The owner decided that every box may be verified |
| Keep restricted boxes unverified | Nothing sensitive leaves | Restricted notes never get divergence flags | Owner's decision |
| Mark every existing source as verified in the migration | No re-run cost | A guess: imports with `verify` false would look verified | Cost is bounded by `--dry-run` instead |

## Consequences

- Text of restricted boxes reaches TypeSafe whenever the owner asks for verification; the owner is the only one who can ask (`verify_sources`, `import_sources`) apart from `remember`, which always asks.
- Running `akasha verify` for a whole account re-verifies sources that were already verified at intake, since they carry no mark; scope it with `--box` and read the dry-run cost first.

## Evidence

Tests: `apps/server/test/verify-sources.test.ts` (scope, bound, cursor, idempotency, dry run, owner only), `apps/server/test/import-sources.test.ts` (a restricted box is verified and marked), `apps/server/test/owner-selection.test.ts`, `libs/core/test/verification.test.ts`, `tools/cli/src/verify-command.test.ts`.

## Revisit when

The owner wants a box that is never sent to TypeSafe, or Jev runs inside Cloudflare.
