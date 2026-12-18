# 0020. Extracted text that raises an open box is held until a box fits it

- Status: Accepted; amends [ADR 0015](0015-media-text-extraction-as-durable-jobs.md) for open boxes
- Date: 2026-12-18
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [ADR 0003](0003-jev-flags-never-changes-data-the-floor-only-rises.md), [ADR 0014](0014-restricted-boxes-never-reject-by-floor-and-sources-move-between-boxes.md), security review of program 3 (HIGH 1)

## Context

ADR 0015 indexes extracted text in the source's own box at the source's sensitivity and records a `higher_sensitivity` divergence when the text raises the source. Intake (ADR 0014) does the opposite for open boxes: text whose floor is above the box is rejected, and the caller is pointed at a box that fits. The extraction path did not apply that rule. Extracted text with health words that arrived in an open public box was indexed there, so the Content role read it through search and read_source. The rule must be the same on both paths.

## Decision

- **Open box, floor above the box: held.** When the floor of the extracted text is above the sensitivity of an open box, the job is not indexed. It writes no excerpt, no search row and no enrichment queue entry, and its status becomes `held`. The job's `last_error` holds the reason `sensitivity floor <floor> above open box <slug>`. The extracted text and the Jev decision, when verification was asked, are kept on the job row (`held_text`, `held_decision`), so no extraction or verification call is repeated.
- **Restricted box: unchanged.** A restricted box accepts the text at its sensitivity and records the `higher_sensitivity` divergence and an audit row, as ADR 0014 does for intake.
- **Re-applied on move.** After `move_sources` commits, each held job of a moved source is evaluated again against its new box. If the floor fits the new box, or the new box is restricted, the job is applied: its text is appended and indexed, divergences and verification merge into the source, its `held_text` and `held_decision` are cleared and its status becomes `done`. If the new open box still does not fit, the job stays `held` and its reason names the new box.
- **Owner visibility.** `extraction_status` lists held jobs next to failed and too-large ones, with the reason that names the box and the floor. Counts include `held`.
- **Export and restore.** A `media_job` record carries `heldText` and `heldDecision`. Restore inserts them; a restored held job is evaluated by the same rules when it is next moved, and it never calls AI.
- **Schema.** `media_jobs` gets the `held` status and the two nullable columns. The table is rebuilt in a new schema entry; earlier entries are not edited.

## Alternatives considered

| Option | Pros | Cons | Why not |
| ------ | ---- | ---- | ------- |
| Index at the source's sensitivity in open boxes (ADR 0015 as written) | Simple, nothing held | Health text in a public box is searchable by the Content role | The floor must not be bypassed by a second path |
| Drop the extracted text when held | No new columns | Moving the source later would need a new AI call | Extraction and verification cost money and time |
| Reject the job as failed | Clear status | Failed jobs are retried by hand; the owner cannot tell the content was fine elsewhere | Held is a state the owner acts on with a move |
| Store held text in R2 | Keeps the job row small | A second store to export and to keep in step with the job | The job row is the one place the runner reads |
| Move the source automatically to a fitting box | No owner action | Moves the source without the owner deciding | Only the owner moves sources (ADR 0014) |

## Consequences

- Held text is not searchable until the owner moves the source to a box that fits it. The extraction status shows how many and which.
- The held text is stored in the owner's database, as the source text already is; it is not exposed to any role except through the export the owner runs.
- A move is one transaction for the sources and a second, idempotent pass over held jobs of those sources. A failure in the second pass leaves the jobs held, never half indexed.
- `held` joins the job status enum, so the CLI counts and the restore schema include it.

## Evidence

Server tests `media-extraction.test.ts` cover an open public box with health text (held, invisible to the Content role, listed in extraction status), a move to a restricted box (indexed there with the divergence), a move that still does not fit (stays held with the new box in the reason), a restricted box (indexed, divergence recorded), and an export and restore round trip of held jobs. `restore-roundtrip.test.ts` covers the export fields.

## Revisit when

Boxes stop having a sensitivity, or a role may read open-box content above its sensitivity by policy.
