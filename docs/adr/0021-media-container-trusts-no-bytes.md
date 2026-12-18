# 0021. The media container trusts no bytes: type check by magic bytes, local-only tools, a restricted ImageMagick policy and a non-root user

- Status: Accepted; hardens [ADR 0018](0018-server-prepares-media-in-a-container.md)
- Date: 2026-12-18
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [ADR 0015](0015-media-text-extraction-as-durable-jobs.md), [ADR 0018](0018-server-prepares-media-in-a-container.md), security review of program 3 (MEDIUM 3)

## Context

The container receives an original that an agent declared with a mime, then hands it to ffmpeg, poppler and ImageMagick. A declared `image/png` that is really an SVG would reach ImageMagick's SVG coder, which can read files and fetch URLs through its delegates. ImageMagick's default policy allows most coders, `@` file lists and URL reads. ffmpeg accepts protocol inputs such as `http:` when handed a name that looks like one. The container ran as root.

## Decision

- **Type check before any tool.** The preparer reads the first twelve bytes and classifies them (PNG, JPEG, WebP, HEIF family, TIFF, PDF, MPEG audio, WAVE, ISO base media, Matroska, AVI). A declared mime that has a known family must match the bytes; a mismatch fails the job with `media type check failed on media <label>: the bytes are not <mime>` and no converter runs. Mimes without a family (text, fonts, unknown) are not checked here.
- **ffmpeg reads local files only.** Every ffmpeg input is preceded by `-protocol_whitelist file`.
- **poppler reads local files only.** pdftotext and pdftoppm take a file path and have no URL protocol; a URL argument fails with `Failed to get size`. Checked in the built image.
- **ImageMagick policy.** The image ships `policy.xml` at `/etc/ImageMagick-7/policy.xml`. Every coder is denied first, then JPEG, JPG, PNG, WEBP, HEIC and TIFF are allowed, then SVG, MVG, MSL, URL, TEXT and LABEL are denied again. `@*` paths and delegates are denied. Resource limits cap memory, map, dimensions, disk, threads and time. ImageMagick applies the last matching policy in the file, so the catch-all comes first.
- **Non-root.** The image runs as `node` (uid 1000). `/work` is created and owned by `node`; the work directory is emptied on delete, not removed, because the process cannot remove a directory from `/`.
- **Command timeout.** Every external command is stopped after ten minutes and fails with the signal that stopped it.

## Alternatives considered

| Option | Pros | Cons | Why not |
| ------ | ---- | ---- | ------- |
| Trust the declared mime | No code | An SVG saved as PNG reaches ImageMagick's coders | The declared mime comes from the caller |
| Sniff with `file(1)` in the container | One tool | Another binary; its output is a text label to parse | The twelve-byte check covers every mime the preparer converts |
| Disable ImageMagick and only use ffmpeg | No coder risk | Loses HEIC and TIFF decoding | HEIC is a supported input |
| Run as root and rely on the policy | Simpler paths | A policy bypass gives root in the container | Least privilege is cheap here |
| Sandbox each tool with seccomp or a second container | Strongest | Cloudflare containers do not expose the knobs | The policy and the byte check cover the reachable surface |

## Consequences

- A file whose bytes do not match its declared mime becomes a failed job with a reason the owner can read; the CLI can then render it locally or ask the owner.
- MPEG program streams (`video/mpeg` with no MPEG-TS sync) and other containers without a family are refused by the check when declared as video; the video families cover MP4, MOV, Matroska/WebM and AVI.
- The image must keep the coder names in the policy in step with the converters: a new converter output needs its coder allowed.
- Restarting a container after a delete keeps `/work`.

## Evidence

Unit tests in `libs/media-preparer` cover the check (SVG as PNG, PNG as HEIC, matching PNG), the ffmpeg whitelist before every input, and the command timeout. `apps/media-container` tests cover the bounded start body, a rendition that disappears and the emptied work directory. The built image was run over HTTP: an SVG saved as PNG failed with the type check reason; a 25 MB PNG, a HEIC, a video with sound, a silent video and a scanned PDF were converted.

## Revisit when

Cloudflare containers expose per-tool sandboxing, or a converter needs a coder outside the policy list.
