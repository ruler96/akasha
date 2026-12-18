# 0015. Media text extraction as durable jobs behind a port

- Status: Accepted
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

Not probed: maximum payload sizes for each model, accepted containers beyond WAV, and quota behaviour under load. The limits in code are conservative choices, not probed values.

## Decision

Extraction is a port, `MediaTextExtractor`, in `libs/core`. It takes bytes, a mime, a kind and a name and returns either text, or no text, and throws `TransientExtractionError` for quota, rate and timeout failures. The Workers AI adapter lives in `apps/server` and is injected into the Durable Object's runner. Tests inject fakes.

- Routing is by mime, in `libs/core`: text decodes directly; PDF, Office and HTML documents go to `toMarkdown`; PNG, JPEG and WebP go to the vision model with a pt-BR prompt that asks for verbatim transcription first; WAV, MP3 and MP4 audio go to Whisper with `language: 'pt'`; everything else is `unsupported`. Video is `unsupported` on the server because the CLI renders audio for it.
- Per-kind server byte limits (text 10 MiB, document 20 MiB, image 10 MiB, audio 25 MiB) mark a job `too_large` at link time without reading the object.
- A link creates a `media_jobs` row (schema version 8) with status `pending | done | failed | unsupported | too_large`, attempts, last error, extracted characters, next attempt instant and update instant. The migration backfills a pending job for every existing `source_media` row.
- Jobs run in the Durable Object alarm, in a time-boxed slice. A slice stops starting jobs after its box and returns the next wake instant. No tool call waits on extraction; `attach_media` and imports only schedule the alarm.
- A transient failure is retried with exponential backoff (30 s doubling to one hour) up to five attempts, then `failed`. Any other failure is `failed` at once. An empty result from a document, image or audio is `failed` with a reason that says a text layer is missing, so the CLI can render pages and attach them.
- Extracted text joins its source as one block labelled `[media <first 12 hex of sha256>]`, appended to the source's stored text, and indexed with the same excerpt rows that intake writes. It therefore carries the source's domain, sensitivity and box, and it is visible exactly where the source is visible.
- The sensitivity floor on extracted text never moves anything. When the extracted text would raise the source above its box, a `higher_sensitivity` divergence is recorded on the source and an audit row is written.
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

- Restore does not call AI. The exported source text and search rows restore with the source, so search and read work after a restore. Job rows are not exported in this change, so a restored brain shows no extraction status for old media. That gap is recorded in Revisit when.
- Jev verification of extracted text is not in this change. A source that asked for verification keeps its verification flag, but its extracted text is not yet verified.
- Costs (estimated from the probe, per item, before any batching): text and PDF with a text layer, zero neurons under the free allocation; a screenshot through the vision model is roughly one request of a few thousand input tokens plus reasoning output, about US$0.001 at the published token prices; a minute of audio through Whisper is about US$0.0005.
- A `wrangler.toml` `[ai]` binding is required in both environments.

## Evidence

- Probe worker and synthetic fixtures were run in a scratch folder, not committed. Account used: the owner's personal account, checked with `wrangler whoami` before any call.
- `libs/core` and `apps/server` tests cover routing and limits, each kind through a fake, retry and backoff, the give-up bound, non-transient failure, unsupported and too-large jobs, search and read_source labels, restricted-box visibility, a five megabyte text attachment, `attach_media` idempotency and owner-only visibility, and a two-thousand-job stress run with a slow extractor and concurrent searches under a one-second bound.

## Revisit when

- Export and restore carry `media_jobs` rows, so extraction status survives a restore without re-running AI.
- Jev verification runs on extracted text for sources that asked for it.
- The payload limits and the vision and Whisper container support are measured with real files at each size class.
- Workers AI pricing or model availability changes.
