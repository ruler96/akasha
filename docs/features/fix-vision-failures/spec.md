# Vision failures: banded reads and retries

**Status:** In review
**Tier:** 🟡
**Owner approval:** pending. The design follows the owner's rule that every input must be indexable and searchable, relayed by the lead on 2026-12-18 with nine failed images from the production backfill.
**ADRs:** [0026](../../adr/0026-dense-images-are-read-in-overlapping-bands.md), [0027](../../adr/0027-transient-provider-errors-retry-with-jitter-and-the-owner-can-rerun-failures.md), amends [0015](../../adr/0015-media-text-extraction-as-durable-jobs.md)
**Not changing:** the vision model, its prompt, `max_completion_tokens` (4096), the media limits, the reasoning switch, the owner-isolation and sensitivity rules of the jobs.

## Problem

Nine images of the owner's backfill ended `failed`, for two reasons.

1. "Vision answer was cut at the completion limit": a dense page transcribes to more than 4096 tokens. The job retried the same call, which cut again.
2. "8005: Internal server error" from Workers AI: a transient provider error that the classifier did not match, so the job failed at once.

There was no owner action to run failed jobs again.

## Goals

- A cut answer is read in pieces: the image is split into three overlapping horizontal bands, each band is read, and the texts are joined in order.
- A provider internal error is transient, keeps its code as the reason, and is retried with bounded attempts and jitter.
- The owner can re-run the failed jobs through the same runner, with `extraction_retry_failed` or `akasha extraction --retry-failed`.

## Non-goals

- Raising `max_completion_tokens`.
- Tiling more than one level: a band that is cut too fails with the cut reason.
- Re-running failed media preparations beyond the retry of failed jobs. The retry resets the failed preparation and its container too, see Preparation failures.
- Changing the attempt bound, the quota rule or the extraction slice.

## Design

### Data flow

1. The alarm runner takes a due image job and calls `extractWithTilesOf` (core), which calls the vision port with the whole image.
2. A `length` answer raises `VisionTruncatedError` on that first call. The runner does not retry the call: it asks `mediaTilerOf` (server) for bands.
3. `mediaTilerOf` cleans the container for the job's original, uploads the bytes, calls `POST /tiles`, downloads each band and cleans the container again.
4. The container's `/tiles` route cuts the image with ImageMagick (`identify`, then `-crop` for each band, 10% overlap between neighbours) and answers with the bands as renditions.
5. The bands are read in parallel by the same vision port. `joinBandTextsOf` joins the texts in order. At each seam it drops only the shared block of the next band, an exact run of at least two lines near both ends, because the previous band already holds it; lines the next band adds above the block are kept (blank ones excepted). See [ADR 0026](../../adr/0026-dense-images-are-read-in-overlapping-bands.md).
6. The job completes with the joined text, indexed like any other extracted text.

Transient failures are retried, with an exponential backoff plus up to ten seconds of jitter, up to five attempts. The owner's retry tool moves failed jobs to pending with no attempts and schedules the alarm.

### Interfaces

- `libs/core`: `VisionTruncatedError`, `TileBand`, `MediaTiler`, `extractWithTilesOf`, `joinBandTextsOf`, `retryableFailedMediaJobCountStatement`, `retryFailedMediaJobsStatement`, `Tool.ExtractionRetryFailed`.
- `libs/media-preparer`: `tileBandsOf`, `createMediaTiler`, `MediaTiler`.
- `apps/media-container`: `POST /tiles` with `{ mime, size, bandCount }`, answering `{ renditions }` or `422 { reason }`.
- `apps/server`: `MediaPreparationPort.tile`, `mediaTilerOf`, the owner tool `extraction_retry_failed` answering `{ retried }`.
- `tools/cli`: `akasha extraction --retry-failed`, printing the queued count.

### Failure handling

- A cut band fails the job with the cut reason: no second tiling.
- No container binding: the cut answer fails the job at once with its reason.
- A tiling failure in the container answers `422` with the reason, which the server treats as a non-transient error, so it is not retried as if the provider were down.
- A tiling that loses its container mid-run (`5xx`) is transient and retried.
- `8005` and "internal server error" are transient; attempts stay bounded, so a job cannot wait forever.
- Retry-failed also re-runs a job whose media preparation failed: the failed preparation and its container are reset with the job, and the job renders on the next run.

## Preparation failures of the backfill

Four media failed in preparation, not in vision, and each now ends as a success or a precise reason:

- An audio-only `video/mp4` failed with `ffmpeg ... exited with status 234`: keyframes need a video stream. A video with sound and no picture is now read as its speech; a video with neither stream fails with `no audio or video stream`.
- The ffmpeg, ffprobe and pdftoppm reasons keep the last stderr lines with paths removed, so the next failure names its cause (`Output file does not contain any stream`).
- Three PDFs failed with `Media preparation produced no renditions`: a PDF whose text layer is present was not rendered, because the probe returned it as "already readable". A PDF is now always rendered to pages, since vision reads the page images, and a PDF that renders no page fails with `no pages rendered`.
- `extraction_retry_failed` re-runs the failed preparations too, in the same transaction as the jobs, capped at the same number of jobs per request.

Held items in `akasha extraction` show their current box, their floor and the box that fits them, as import suggests. The listing pages through every item with `offset` and `itemTotal`, so no item is cut at the page size.

## Open questions → answers

| Question | Options | Owner's answer | Date |
| -------- | ------- | -------------- | ---------- |
| Band count and overlap | 2 bands, 3 bands, a height rule | 3 bands, 10% overlap, from the lead's brief | 2026-12-18 |
| Re-run preparation failures too | include them, or leave them listed | Included: the retry resets the failed preparation and its container in one step | 2026-12-18 |

## Test strategy summary

Red tests were committed before the implementation (`cfd1562`). Unit tests cover the joining rule and the tiling decision (core), the band geometry and crop commands (preparer), the `/tiles` route (container), the 8005 classification and the retry-failed and jitter behaviour in the runner (server), and the `--retry-failed` call (CLI). A real vision run on a synthetic 120-line image is recorded in the test plan.
