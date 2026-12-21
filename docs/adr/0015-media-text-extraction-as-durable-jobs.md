# 0015. Media text extraction as durable jobs behind a port

- Status: Accepted; open-box holding amended by [ADR 0020](0020-extracted-text-that-raises-an-open-box-is-held.md); a vision answer cut at its limit is read in bands by [ADR 0026](0026-dense-images-are-read-in-overlapping-bands.md), and transient retries gain jitter and an owner re-run by [ADR 0027](0027-transient-provider-errors-retry-with-jitter-and-the-owner-can-rerun-failures.md); amended by [ADR 0018](0018-server-prepares-media-in-a-container.md): video, oversized images and audio, HEIC/HEIF/TIFF and scanned PDFs are prepared by the server when it has the container binding
- Date: 2026-12-17
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [ADR 0010](0010-import-provenance-and-media-in-r2.md), [ADR 0003](0003-jev-flags-never-changes-data-the-floor-only-rises.md), [ADR 0004](0004-one-durable-object-sqlite-database-per-owner.md), [ADR 0012](0012-query-guided-reading-and-passage-level-search.md), Cloudflare Workers AI docs (`toMarkdown`, `@cf/google/gemma-4-26b-a4b-it`, `@cf/openai/whisper-large-v3-turbo`)

## Context

About five hundred inputs of an owner's archive were stored but not searchable: screenshots without OCR, scanned PDFs, large video and audio, text over the 200k character limit, and documents whose extracted text failed. The owner's rule is that every input must be indexable and searchable. Extraction must not sit in the planning agent, must not block a tool call, and must not need a local OCR or PDF binary in the server.

Probes on the owner's Cloudflare account with synthetic files (a screenshot with Portuguese text, a scanned-style PDF, a 6 s 16 kHz WAV with speech, a text file), total spend far below US$0.05:

| Input | Path | Result |
| ----- | ---- | ------ |
| Text file (`text/plain`) | `toMarkdown` | Exact text, 10 ms |
| Scanned PDF (image only) | `toMarkdown` | Metadata and empty page sections, no text. No OCR |
| PNG screenshot | `toMarkdown` | A paraphrase in English with a translation of each line. Not verbatim |
| PNG screenshot | vision chat, `image_url` data URL, pt-BR prompt | Verbatim transcription of every line, without the accents the image lacks; about 13 s, reasoning tokens billed |
| WAV 16 kHz mono, speech | Whisper large v3 turbo, base64 `audio`, `language: 'pt'` | Exact transcript with segments, about 2.8 s for 6 s of audio |

Size probe (real Workers AI calls, synthetic files, `wrangler dev --remote`, personal account):

| File | Path | Result | Latency | Chars out |
| ---- | ---- | ------ | ------- | --------- |
| PNG 3000x2000 screenshot, 4.5 MB | vision | ok | 6.2 s | 223 |
| JPEG 1280 px, 1.2 MB | vision | ok | 16.6 s | 217 |
| JPEG large, 12.1 MB | vision | ok | 14.1 s | 213 |
| PNG A4 at 150 DPI, 15.0 MB | vision | ok | 24.1 s | 222 |
| PNG 81 MB | vision | worker error 1102 (resource limit) | n/a | n/a |
| JPEG 20.9 MB | vision | fail: 8006 request body exceeds the maximum supported size | 0.7 s | n/a |
| MP3 16 kHz mono 32 kbps, 10 min, 2.4 MB | Whisper | ok | 53.1 s | 4182 |
| WAV 16 kHz mono, 13 min, 25.0 MB | Whisper | ok | 46.0 s | 5452 |
| PDF text layer, 8.1 MB | toMarkdown | ok | 0.2 s | 8222 |
| DOCX, 4.7 MB | toMarkdown | ok | 0.3 s | 118905 |
| XLSX, 4.8 MB | toMarkdown | ok | 0.2 s | 99027 |
| HTML, 0.65 MB / 1.97 MB / 3.9 MB | toMarkdown | ok | 3.0 s / 31.2 s / 222.5 s | not captured |

The image fixtures carry short text, so these counts show whether a call completes, not how well large images transcribe. Quality was spot-checked on the 4.5 MB screenshot only (exact lines). HTML conversion time grows faster than its size, which is why the document limit is not the only guard against it. The 15 MB PDF target was not reached; the largest PDF probed is 8.1 MB.

Limits that follow from the probe: images 15 MiB (the largest accepted size), audio 25 MiB (the largest accepted size, measured to 13 minutes), text 10 MiB, documents 20 MiB. Quota (code 4006) and rate-limit behaviour under load are not probed.

## Decision

Extraction is a port, `MediaTextExtractor`, in `libs/core`. It takes bytes, a mime, a kind and a name and returns either text, or no text, and throws `TransientExtractionError` for quota, rate and timeout failures. The Workers AI adapter lives in `apps/server` and is injected into the Durable Object's runner. Tests inject fakes.

- Routing is by mime, in `libs/core`: text decodes directly; PDF, Office and HTML documents go to `toMarkdown`; PNG, JPEG and WebP go to the vision model with a pt-BR prompt that asks for verbatim transcription first; WAV, MP3 and MP4 audio go to Whisper with `language: 'pt'`; everything else is `unsupported`. Video is `unsupported` on the server because the CLI renders audio for it.
- Per-kind server byte limits (text 10 MiB, document 20 MiB, image 15 MiB, audio 25 MiB) mark a job `too_large` at link time without reading the object.
- A link creates a `media_jobs` row (schema version 8) with status `pending | done | failed | unsupported | too_large`, attempts, last error, extracted characters, next attempt instant and update instant. The migration backfills a pending job for every existing `source_media` row.
- Jobs run in the Durable Object alarm, in a time-boxed slice. A slice stops starting jobs after its box and returns the next wake instant. No tool call waits on extraction; `attach_media` and imports only schedule the alarm.
- A transient failure is retried with exponential backoff (30 s doubling to one hour) up to five attempts, then `failed`. Any other failure is `failed` at once. An empty result from a document or audio is `failed` with a reason that says a text layer is missing, so the CLI can render pages and attach them. An empty result from an image is `failed` with an image reason, because rendering pages does not help an image. A vision answer cut at its completion limit is read in overlapping bands ([ADR 0026](0026-dense-images-are-read-in-overlapping-bands.md)), not retried. Vision calls disable the model's reasoning, which otherwise spends the completion budget and leaves no answer.
- Extracted text joins its source as one block labelled `[media <first 12 hex of sha256>]`, appended to the source's stored text, and indexed with the same excerpt rows that intake writes. It therefore carries the source's domain, sensitivity and box, and it is visible exactly where the source is visible, except that an open box does not index text its floor puts above the box (held, ADR 0020).
- The sensitivity floor on extracted text never moves anything. When the extracted text would raise the source above its box, a `higher_sensitivity` divergence is recorded on the source and an audit row is written. In an open box that case is held instead: nothing is indexed until the owner moves the source to a box that fits ([ADR 0020](0020-extracted-text-that-raises-an-open-box-is-held.md)).
- Owner tools: `attach_media` links registered media to the live source with an external reference, idempotently, and reports `attached | unchanged | error` per attachment. `extraction_status` counts the jobs per status and lists failed and too-large jobs with their reasons.

## Alternatives considered

| Option | Pros | Cons | Why not |
| ------ | ---- | ---- | ------- |
| Extract synchronously in `import_sources` | Simple, one round trip | A 420 MB video or a scanned PDF blocks the call for minutes and fails the batch | Owner rule: no tool call waits on AI work |
| Use `toMarkdown` for images | One API for every kind | Paraphrases and translates; loses the verbatim text search needs | Probe: verbatim transcription needs the vision chat path |
| Run OCR in the CLI with tesseract | No neuron spend | Makes every agent install local OCR; the owner rejected it | Owner rule: the plan builder must not need local OCR |
| A separate search index per media | Isolated from source text | Breaks box and sensitivity scoping, passages and read_source labels | Excerpts of the source reuse every existing scope rule |
| Store the job state in R2 | Keeps the SQL schema unchanged | Not queryable for status counts or the alarm | A table is the only place the runner can claim work cheaply |

## Consequences

- Restore does not call AI. The exported source text and search rows restore with the source, and the `media_job` records carry status, attempts, last error and extracted characters, so a restored brain shows the same extraction status and never re-extracts done media.
- Daily allocation errors (code 4006) reschedule the job to the next UTC midnight with a jitter of up to five minutes and do not count an attempt; rate limits and timeouts back off and count.
- Jev runs on the extracted block only when the source asked for verification; its divergences merge into the source in the same transaction as the text.ed in Revisit when.
- Costs (estimated from the probe, per item, before any batching): text and PDF with a text layer, zero neurons under the free allocation; a screenshot through the vision model is roughly one request of a few thousand input tokens plus reasoning output, about US$0.001 at the published token prices; a minute of audio through Whisper is about US$0.0005.
- A `wrangler.toml` `[ai]` binding is required in both environments.

## Evidence

- Vision probe on the owner's personal account, synthetic images, with the same request as the adapter: a dense 45-line page (1600x2300) with reasoning on (the default) finished with `finish_reason` `length` at 2048 completion tokens and an empty `content` string; with reasoning off it finished with `stop` at about 1536 tokens. A 1280x720 blank frame and a short text page answered with `stop` in either mode. Reasoning is reported only as a count under `usage`; the default response also carries an undocumented `reasoning_content` field, which is not read.
- Probe worker and synthetic fixtures were run in a scratch folder, not committed. Account used: the owner's personal account, checked with `wrangler whoami` before any call.
- `libs/core` and `apps/server` tests cover routing and limits, each kind through a fake, retry and backoff, the give-up bound, non-transient failure, unsupported and too-large jobs, search and read_source labels, restricted-box visibility, a five megabyte text attachment, `attach_media` idempotency and owner-only visibility, and a two-thousand-job stress run with a slow extractor and concurrent searches under a one-second bound.

## Revisit when

- The HTML conversion time (222 s at 3.9 MB) needs a size or a pre-conversion step before the document limit is raised.
- The 20.9 MB image rejection puts the vision request body limit between 15 MB and 21 MB of file; a Cloudflare Images resize would lift the limit.
- Large-image transcription quality needs a fixture with dense real text.
- Workers AI pricing or model availability changes.

## Amendments

- 2026-12-18: where preparation runs changed with [ADR 0018](0018-server-prepares-media-in-a-container.md). The Decision line "Video is `unsupported` on the server because the CLI renders audio for it" no longer holds when the container binding exists: the container makes renditions of video, long audio, scanned PDFs, HEIC/TIFF and oversized images. Text extraction itself did not move: the Durable Object alarm still extracts text from every rendition and original with Workers AI (`workersAiExtractor` in `apps/server/src/media-extractors.ts`, wired in `apps/server/src/brain-store.ts`), and the container never extracts text.
- 2026-12-18: a vision answer cut at its completion limit is tiled into bands by [ADR 0026](0026-dense-images-are-read-in-overlapping-bands.md), not retried as it stands, because the same call cuts again. A provider internal error (`8005`) is transient and keeps its code as the reason; transient retries add jitter, and the owner re-runs failed jobs with `extraction_retry_failed` ([ADR 0027](0027-transient-provider-errors-retry-with-jitter-and-the-owner-can-rerun-failures.md)).
- 2026-12-18: text over the remembered-text limit is split into linked parts instead of being refused. A text up to 32 MiB (the hard ceiling `MEDIA_TEXT_CEILING_BYTES`, above the largest file seen, 29.9 MB) is read in 8 MiB windows, cut at line breaks into parts of at most 200,000 characters, and written one part per slice. Each part is a source in the original's box, titled `<title> (parte i de N)`, and linked to the original and its neighbours by `part_of_source_id` and `part_index`. The whole text is checked before any part is written: if one part would be held, the job is held with no part written, and a move re-queues it. Each part runs Jev verification on its first 90,000 characters, the verifier's limit, and the same injection check as the media path; a part with injection text is flagged, and a part without a Jev decision fails the job with no part written. A text above the ceiling stays `too_large` with its reason. Retry moves a `too_large` text that now fits under the ceiling back to `pending`. The part link is written in the append-only migration `MEDIA_SPLIT_SCHEMA_SQL`, and export and restore carry it. An export made before the link fields existed restores with no part, since the fields are optional on restore and written as null.
- 2026-12-21: the text ceiling `MEDIA_TEXT_CEILING_BYTES` is raised from 32 MiB to the upload cap `MEDIA_MAX_BYTES` (100 MiB), so a text is never refused for its size when it can be uploaded. The split reads 8 MiB windows by range whatever the size, so it never holds the whole text. A real totality row with a 97.6 MiB text (102,388,855 bytes, wrangler dev) splits into 512 parts, finds the last part by its term, and does not crash. The worker peak in that run was 325 MiB against a 183 MiB baseline of the local process. That sampler measures the whole local runtime, not a Durable Object, so the 128 MB Durable Object limit is not proven by this run.
