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
- A verification is requested when intake runs Jev for the source (`verify`; `remember` always asks) and answered once Jev has answered. The record is the table `source_verification (source_id, requested_at, verified_at)`, Durable Object schema version 7, appended to `SCHEMA_MIGRATIONS`: `verified_at` stays empty while Jev has not answered (no key, outage). A source whose intake did not ask (`verify` false or absent) has no row. The table is empty after the migration: sources stored before this decision have no record, because the schema never recorded who asked. It is not exported, so a restore leaves sources with no record until the owner runs the command below. `forget` deletes the row.
- The owner-only tool `verify_sources` takes `maxSources` (1 to 20), optional `boxSlug`, `sourceIds` (at most 50), `cursor` and `dryRun`. It reads current sources whose verification was requested and not answered, in id order after the cursor, and with `includeUnrecorded` also the sources with no row (before this decision, or stored with `verify` false); an item that opted out is never sent without that explicit flag. It sends the stored text of each to Jev (the text of the source queue: the trimmed lines of the original with blank lines and WebVTT cue lines dropped, bounded to the same 90,000 characters; the original text is not stored, so this is the closest text to what intake judged), appends the verifier divergences to the source, raises `injection_suspected` when Jev says so, writes the mark and one audit row per source. A `verifier_unavailable` divergence is dropped when a later run succeeds. A source Jev cannot answer for stays unverified and is retried by a later run. One run at a time per owner (a concurrent call answers that verification is already running) and at most 40 sources in any 60 seconds, counted from the audit rows. Calling it again after a full run finds nothing left, so it is idempotent. `nextCursor` is set when the page was full. `dryRun` writes nothing and returns the count and the cost estimate of that page, computed from the real request body of each source. A connection limited to some boxes refuses it like every other account-wide owner tool.
- `akasha verify --box <slug> [--dry-run] [--include-unrecorded]` loops `verify_sources` by cursor until `nextCursor` is null, waiting out HTTP 429 with the existing backoff, and prints the totals; the dry run prints the number of sources and the estimated cost without sending anything.

## Alternatives considered

| Option | Pros | Cons | Why not |
| ------ | ---- | ---- | ------- |
| A per-box `verificationAllowed` flag | The owner chooses box by box | A second privacy switch beside `restricted`, a schema backfill and a tool | The owner decided that every box may be verified |
| Keep restricted boxes unverified | Nothing sensitive leaves | Restricted notes never get divergence flags | Owner's decision |
| Mark every existing source as verified in the migration | No re-run cost | A guess: imports with `verify` false would look verified | Cost is bounded by `--dry-run` instead |
| Verify every source with no mark by default | One command covers old and new brains | An item imported with `verify` false would be sent anyway | The opt-out is honoured; old brains need `--include-unrecorded` |

## Consequences

- Text of restricted boxes reaches TypeSafe whenever intake or `verify_sources` asks for it. `remember` always asks, from any role, so any connection that can write to a restricted box (the owner, or a role whose grant names the box) causes the text it files there to be sent to TypeSafe. `verify_sources` and `import_sources` are owner only.
- Running `akasha verify --include-unrecorded` on a brain from before this decision verifies sources that may already have been verified at intake, since they carry no record; scope it with `--box` and read the dry-run cost first.

## Evidence

Tests: `apps/server/test/verify-sources.test.ts` (scope, bound, cursor, idempotency, dry run, requested versus unrecorded, single flight, rate, `remember` verifying a restricted box from a non-owner role, owner only), `apps/server/test/import-sources.test.ts` (a restricted box is verified and marked), `apps/server/test/owner-selection.test.ts`, `libs/core/test/verification.test.ts`, `tools/cli/src/verify-command.test.ts`.

## Revisit when

The owner wants a box that is never sent to TypeSafe, or Jev runs inside Cloudflare.
