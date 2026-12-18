# 0016. The CLI makes renditions locally and attaches them to the source

- Status: Accepted; amended by [ADR 0018](0018-server-prepares-media-in-a-container.md): the server prepares renditions when it can, and this CLI path is the fallback and `--prepare-locally`
- Date: 2026-12-17
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [ADR 0010](0010-import-provenance-and-media-in-r2.md), [ADR 0014](0014-restricted-boxes-never-reject-by-floor-and-sources-move-between-boxes.md), the program 3 contract (every input searchable)

## Context

Some inputs cannot be read by the server as they are: a video's speech and on-screen content, a long audio file, a PDF without a text layer, HEIC and TIFF images. The server extracts text from images, PDFs and audio, but it cannot cut a container, read a screen recording's audio track or render PDF pages. The owner's rule is that every input must be searchable, and that the plan builder must not need local OCR or PDF tools.

## Decision

- The CLI prepares renditions before upload, behind a `MediaPreparer` port with a shell adapter (`ffprobe`, `ffmpeg`, `pdftotext`, `pdftoppm`, `sips`) and a fake for tests.
- Renditions:
  - Video: mono 16 kHz mp3 speech chunks of ten minutes, only when the video has an audio stream (a screen recording without sound is skipped, not failed).
  - Video: one JPEG keyframe every 30 seconds, at most 40 frames; a longer video gets 40 frames spread evenly over its duration; each frame is scaled to at most 1280 px wide. Keyframes make on-screen captions, slides and screens searchable through the server's image extraction.
  - Audio above 20 MiB: the same speech chunks. Smaller audio goes to the server as it is.
  - PDF with no text in its first three pages: one PNG per page at 150 DPI.
  - HEIC, HEIF and TIFF: JPEG.
- Renditions are uploaded through the existing media path and linked to the same source with `attach_media`. The state file records which originals are rendered and which items are attached, so a re-run only does the missing work.
- A missing tool stops the run and names the tool and how to install it. A tool that fails on one file fails only that file, which is retried on the next run.
- The audio size limit and the chunk size are set so one chunk fits the server's audio limit. Until the server's limit is shared as a core constant, they are local constants in `tools/cli/src/constants.ts`.

## Alternatives considered

| Option | Pros | Cons | Why not |
| ------ | ---- | ---- | ------- |
| The server cuts video and renders PDFs | One place for media | Cloudflare Workers have no ffmpeg or poppler, and the budget per call is small | The runtime cannot run these tools |
| Ask the plan builder agent to prepare renditions | No CLI tooling | Every agent needs the tools and gets it differently; the owner's rule forbids it | The owner rule: akasha owns extraction |
| Keyframes only for videos without sound | Fewer files | Screen recordings are exactly the case where the frames carry the content | Every input must be searchable |
| One keyframe per second | Finer coverage | Hundreds of uploads per video; most frames repeat | Thirty seconds and at most 40 frames keep uploads bounded |

## Consequences

- A video of 40 minutes gives up to 40 keyframes plus its speech chunks; a 300-page scanned PDF gives 300 PNG uploads. Attachments are sent 20 hashes at a time.
- The CLI needs ffmpeg (which ships ffprobe) and poppler installed on the machine that imports; macOS provides sips.
- A video whose duration cannot be read fails explicitly and is retried on each run.

## Evidence

Unit tests with a scripted command runner in `tools/cli/src/media-preparer.test.ts` cover a video with and without sound, keyframe times for short and long videos, missing ffprobe, and unreadable duration. `tools/cli/src/import-command.test.ts` covers backfill and attachment with the fake preparer. One test runs real ffmpeg when it is installed.

## Revisit when

The server's audio byte limit changes (the chunk size and `AUDIO_DIRECT_MAX_BYTES` follow it), or a file needs a rendition that cannot be made with these tools.
