# 0027. Transient provider errors retry with jitter, keep their provider code, and the owner can re-run failed jobs

- Status: Accepted; amends [ADR 0015](0015-media-text-extraction-as-durable-jobs.md): the transient retry gains jitter, and the owner gets a retry of failed jobs
- Date: 2026-12-18
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [ADR 0015](0015-media-text-extraction-as-durable-jobs.md), [ADR 0026](0026-dense-images-are-read-in-overlapping-bands.md)

## Context

In the same backfill, two images failed with "8005: Internal server error" from Workers AI. A provider internal error is transient, but the classifier did not match it, so the job failed at once. Retries of a transient failure all fire at the same instant, and a job that failed before the owner's fix had no way to run again through the same runner.

## Decision

- A provider internal error (`8005`, "internal server error") is transient: it is retried with backoff up to `MEDIA_JOB_MAX_ATTEMPTS` (5) attempts, then the job is `failed`. The reason keeps the provider's code, so the owner can read it in `extraction_status`.
- Each transient retry adds jitter of up to `MEDIA_JOB_BACKOFF_JITTER_MAX_MILLISECONDS` (10 s) to the exponential backoff. The backoff function itself stays exact, and the jitter is applied where the retry instant is set.
- The owner re-runs failed jobs with the `extraction_retry_failed` owner tool, or `akasha extraction --retry-failed`. It moves each `failed` job back to `pending` with no attempts and schedules the same alarm runner. A job whose media preparation failed is re-run too: its failed preparation goes back to `pending` with no attempts and no uploaded bytes, in the same transaction, so the container uploads again. The fixes for the deterministic preparation failures (an audio-only video, a PDF with a text layer, an ffmpeg error) only reach a job through this re-run.
- A job still cannot wait forever: transient attempts are bounded, and a daily allocation error (`4006`) keeps its own rule of [ADR 0015](0015-media-text-extraction-as-durable-jobs.md).

## Alternatives considered

| Option | Pros | Cons | Why not |
| ---- | ---- | ---- | ---- |
| Treat 8005 as non-transient and let the owner re-import | No runner change | A provider blip becomes a manual step for the owner | Owner rule: every input must be searchable without a manual step |
| A cron that re-runs every failed job | No owner action | Re-runs jobs that will never succeed, and spends the vision budget on them | The owner should choose when to spend |
| Jitter on the backoff function | One place | Changes the exact values that existing tests pin | Jitter where the instant is set keeps the backoff pure |
| Re-run preparations too | Covers scanned PDFs, video and oversized images | Preparation state and the container's upload state must be reset together | Taken: the preparation and the job are reset in one transaction |

## Consequences

- A failed job the owner re-runs gets a fresh five attempts.
- The retry tool counts the `failed` jobs it queues, and it resets their failed preparations in the same transaction, so the count is the number of jobs it queued. One request queues at most `MEDIA_RETRY_FAILED_MAX_JOBS` (20) jobs, since each job can cost up to four vision calls per attempt; the owner runs it again for the rest.
- Jitter spreads retries by up to ten seconds; it does not stop a sustained outage, which the attempt bound still ends.

## Evidence

- `libs/core/src/media-tiling.test.ts` and `apps/server/test/media-extraction.test.ts` cover the 8005 classification, the jitter on the transient retry, the retry-failed tool (queued count, runner completion, and a no-op when nothing failed).
- `tools/cli/src/extraction-command.test.ts` covers the `--retry-failed` call.

## Revisit when

- Re-running failed preparations is done in one transaction with the job reset (see Decision).
- The backfill shows sustained provider outages, which would need a circuit breaker rather than more attempts.
