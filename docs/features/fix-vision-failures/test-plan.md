# Test plan: vision failures

Evidence is recorded by the tester: the commit, the command and the count. Nothing is ticked without it.

## Unit

- [x] A band joins after the previous band with two shared lines: the seam lines are kept once. Input: `Linha 03\nLinha 04` then `Linha 03\nLinha 04\nLinha 05`. Expect one `Linha 03`, one `Linha 04`.
- [x] The seam is found after lines a band adds above its overlap: only the shared block is dropped, and the lines above it are kept (blank ones excepted).
- [x] The seam is found when the previous band ends with a line the next band does not repeat, and that line is kept.
- [x] A shared block beyond the search window (ten lines) is not taken as a seam.
- [x] A single shared line is kept twice. Input: `Alfa\nTotal: 10` then `Total: 10\nBeta`. Expect both lines.
- [x] Three bands join in order, each seam dropped once.
- [x] A cut answer tiles the image and joins the band texts; the extractor sees the bands as `image/png` with the same name and kind.
- [x] No tiler: the cut answer is rethrown, and the job fails with the cut reason.
- [x] A band that is cut too is not tiled again.
- [x] Band geometry for 1000 px in 3 bands: `[0,350]`, `[316,684]`, `[650,1000]`.
- [x] The magick crop uses the image width and the band height, and names bands `band-01.png` in order.
- [x] `POST /tiles` answers the bands; a band is served as a rendition; `409` before the whole upload; `422` with the reason on failure.
- [x] `8005: Internal server error` is transient and keeps its text as the reason.
- [x] A longer number that contains 8005 (`18005`) is not taken for the provider error.
- [x] `POST /tiles` refuses a band count above `TILES_MAX_BAND_COUNT` with `400` and tiles nothing.
- [x] The stderr of a failed ffmpeg, ffprobe or pdftoppm keeps its last lines in the reason, with no path (`exited with status 234: ...`).
- [x] An audio-only video is rendered as its speech and takes no keyframe; a video with no audio or video stream and a sound file with no sound track fail with a precise reason.
- [x] A PDF with a text layer is rendered to pages too; a PDF that renders no page fails with `no pages rendered`.
- [x] `extraction_retry_failed` also resets the failed preparation, and the job renders on the next run.
- [x] `extraction_status` pages with `offset`, returns `itemTotal`, and gives each held item its current box, floor and fitting box.
- [x] `akasha extraction` pages through every item and prints the box of each held item.

## Request level and end to end (Durable Object, fake port)

- [x] A dense image whose answer is cut is tiled, its three bands are read, the joined text is indexed, the job is `done` with one attempt, and the text is searchable.
- [x] A dense image with no container fails at once with the cut reason and one attempt.
- [x] A tiling the container cannot answer (a transient preparation error) leaves the job pending with one attempt and its reason.
- [x] A transient retry waits the backoff plus jitter (the test pins jitter at its ceiling).
- [x] `extraction_retry_failed` moves the failed job to pending with zero attempts, reports `{ retried: 1 }`, and a slice then finishes it.
- [x] `extraction_retry_failed` reports `{ retried: 0 }` and leaves done jobs alone.

## CLI

- [x] `akasha extraction --retry-failed` calls `extraction_retry_failed` once and reports the queued count.

## Real model (synthetic data, owner's personal account, US$0.05 budget)

- [x] `wrangler whoami` shows dhyegofernando@gmail.com and account e2035d8e0b7173d520ccf643f6f4661c before any call.
- [x] A synthetic PNG of 120 lines (1600x2600) through the real `workersAiExtractor`: one call, `stop`, 114 lines transcribed. It does not reach the limit at this density.
- [x] A synthetic PNG of 200 lines (1600x4200) through the real extractor and `extractWithTilesOf`: the whole call is cut (`length`, `VisionTruncatedError`), three bands are read, and the joined text is 192 lines over four model calls. Bands were cut with ImageMagick locally, the container being absent here. The probe was a throwaway Worker in the scratchpad, not in the repo; the budget was US$0.05 and the calls were about a dozen.

## Evidence

The unit and end-to-end runs are recorded in the commit message and the PR. Real-model results are in the list above. Findings: the model may stop with fewer lines than the page holds (114 of 120) without a cut, the bands' transcriptions differ in wording at the seam, and the model adds commentary lines. The join therefore keeps some seam duplicates; see ADR 0026 consequences.
