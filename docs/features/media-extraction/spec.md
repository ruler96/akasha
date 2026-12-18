# Media text extraction

**Status:** In review
**Tier:** 🔴 (schema version 8, storage, new owner tools, Jev on stored text)
**Owner approval:** pending
**ADRs:** [0015](../../adr/0015-media-text-extraction-as-durable-jobs.md)
**Not changing:** owner isolation (jobs live in each owner's Durable Object), the sensitivity floor (it only records divergences), box scope of search and reads.

## Problem

About five hundred inputs of an owner's archive were stored but not searchable: screenshots without OCR, scanned PDFs, large video and audio, text over the intake limit. The owner's rule is that every input is indexable and searchable.

## Goals

- Every media linked to a source gets an extraction job that runs in the background.
- Extracted text becomes searchable and readable under the same source, box and sensitivity.
- Transient quota and rate limits never fail a job permanently. A daily allocation error waits for the next UTC midnight and does not spend an attempt.
- Jev verification covers extracted text when the source asked for verification.
- Export and restore carry extraction state; a restore never calls AI again.
- No tool call waits on extraction.

## Non-goals

- OCR or rendering in the server. The CLI renders PDF pages and resized JPEGs as separate attachments.
- Video transcoding. The CLI extracts audio; the server marks video `unsupported`.
- Resizing images on the server. Measured limits are published and the CLI honours them.

## Design

### Data flow

1. `import_sources` and `attach_media` link media to a source and insert one `media_jobs` row per link. The status is `pending`, or `unsupported` or `too_large` decided from the mime and size without reading the object.
2. Linking schedules the BrainStore alarm. A later `remember` or import also schedules it.
3. The alarm runs one time-boxed slice (20 s). Each due job reads the object from R2, runs the injected `MediaTextExtractor`, then in one transaction appends a labelled block to the source text and indexes its excerpts. When the source asked for verification, Jev runs on the block first, and its divergences and injection flag merge into the source in the same transaction.
3a. An open box does not index extracted text whose floor is above the box: the job becomes `held` ([ADR 0020](../../adr/0020-extracted-text-that-raises-an-open-box-is-held.md)). A restricted box indexes it and records the divergence.
4. The slice returns the next wake instant (earliest pending job) and the alarm is set to it.
5. Export carries `media_job` records. Restore inserts them without AI; done jobs are never queued again.

### Interfaces

- Core port `MediaTextExtractor` and `MediaVerifier` (injected). Adapters: Workers AI (`toMarkdown`, vision chat, Whisper) and fakes in tests.
- Owner tools `attach_media` (`{ attachments: [{ externalReference, sha256s }] }` → `{ results }`) and `extraction_status` (→ `{ counts, items }`).
- Export record `media_job`: `sourceId, sha256, status, attempts, lastError, extractedCharacters, nextAttemptAt, updatedAt`.

### Failure handling

| Failure | Result | Attempts |
| ------- | ------ | -------- |
| Daily allocation exhausted (code 4006) | pending, next attempt at the next UTC midnight plus up to 5 min jitter | not counted |
| Rate limit, quota burst, timeout | pending, exponential backoff from 30 s, capped at 1 h | counted, failed after 5 |
| Other error | failed with the error message (truncated) | counted |
| Document, image or audio with no text | failed with the no-text-layer reason | counted |
| Object missing from R2 | failed | counted |
| Source row gone | failed | counted |
| Jev unavailable | job done; source stays unverified until `verify_sources` | n/a |
| Extracted text raises an open box above its floor | job `held` with the reason `sensitivity floor <floor> above open box <slug>`; nothing indexed; text and Jev decision kept on the job; a move to a box that fits applies it without AI ([ADR 0020](../../adr/0020-extracted-text-that-raises-an-open-box-is-held.md)) | not counted |

## Open questions → answers

| Question | Options | Owner's answer | Date |
| -------- | ------- | -------------- | ---------- |
| Jev on extracted text | run on the block only / run on the whole source | Jev on everything: run on the block when the source asked for verification | 2026-12-18 |
| Quota handling | count an attempt / reschedule to UTC midnight | reschedule, no attempt | 2026-12-18 |
| Limits | server resize / explicit limit for the CLI | explicit limit, measured with real Workers AI calls | 2026-12-18 |

## Test strategy summary

Unit tests in `libs/core` cover routing, limits and backoff. Server tests cover each kind through a fake, retry and give-up, non-transient failure, quota reschedule, unsupported and too-large jobs, search and read labels, restricted-box visibility, a 5 MB text attachment, `attach_media` idempotency and owner-only visibility, Jev with a fake verifier, move and forget, export and restore round trip, and a two-thousand-job stress run with concurrent searches.
