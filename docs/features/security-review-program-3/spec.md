# Security review of program 3

**Status:** In review
**Tier:** 🔴 (owner isolation of held media, the media container, the CLI error path)
**Owner approval:** the lead's decisions, recorded in the PR
**ADRs:** [0020](../../adr/0020-extracted-text-that-raises-an-open-box-is-held.md), [0021](../../adr/0021-media-container-trusts-no-bytes.md)
**Not changing:** owner isolation between Durable Objects, the sensitivity floor (it only raises), the box scope of search and reads, the public tool names.

## Problem

A security review of program 3 found seven issues: extracted media text indexed in an open box above its floor, no injection flag on extracted text, a media container that trusted its input and ran as root, unbounded or unguarded container paths, an HTML decoder that resolved prototype names and emitted surrogates, a `renditionOf` that accepted any media, and CLI tool errors that echoed unredacted text.

## Findings and fixes

| # | Finding | Fix | Test |
| - | ------- | --- | ---- |
| HIGH 1 | Extracted text indexed at the source's sensitivity in an open box even when its floor is higher | An open box holds the job (`held`), keeps the text and Jev decision, and a move re-applies it; restricted boxes keep indexing with the divergence (ADR 0020) | `apps/server/test/media-extraction.test.ts` › held extracted text in an open box |
| MEDIUM 2 | Extracted text never carries the rule-based injection flag | The flag is OR-ed in, persisted without a decision, and surfaced in read_source, read_sources and search as `injectionSuspected` | `media-extraction.test.ts` › injection flags of extracted text |
| MEDIUM 3 | Container: ImageMagick coders and paths, ffmpeg protocols, root user, no byte check | `policy.xml`, `-protocol_whitelist file` before every ffmpeg input, `USER node`, magic-byte check before any converter (ADR 0021); poppler confirmed local-only | `libs/media-preparer/src/media-preparer.test.ts` › media type check; the image was run over HTTP |
| LOW 4 | No spawn timeout; unguarded rendition stream; unbounded `/start` body | `COMMAND_TIMEOUT_MILLISECONDS`; stream error listener; `START_BODY_MAX_BYTES` | `command-runner.test.ts`; `apps/media-container/src/adapters/media-service.test.ts` |
| LOW 5 | `&constructor;` resolved to a prototype function; `&#1114112;` and surrogates threw or produced invalid UTF-8 | Named entities in a `Map`; code points out of range or surrogates stay as written | `apps/server/test/html-text.test.ts` |
| LOW 6 | `renditionOf` accepted any media as a rendition or an original | A rendition must be a JPEG, PNG or MP3; the original must need preparation (or be a PDF) | `apps/server/test/media-preparation.test.ts` › attach_media with renditionOf |
| LOW 7 | CLI tool errors were not redacted or bounded | Tool error text goes through the server error redaction; the token pattern matches `owner:grant16:secret32` for any owner id | `tools/cli/src/protocol-client.test.ts` › callToolText |

## Not done, on purpose

- `renditionOf` does not refuse an original linked to another source. The same media may live in two boxes, and the media-preparation test "never renders an original again" pins that a second source may attach renditions of an original the server already rendered.
