# Test plan

- [x] Held: an open public box with health text is held, invisible to the Content role, listed by extraction status. Evidence: `media-extraction.test.ts` › held extracted text in an open box.
- [x] Held: a move to a restricted box indexes it and records the divergence.
- [x] Held: a move to an open box that still does not fit keeps it held and names that box.
- [x] Held: a restricted box indexes at once and records the divergence.
- [x] Held: a held Jev decision is applied on move without asking Jev again.
- [x] Held: export and restore carry the held text and the status; a later move indexes it without AI.
- [x] Injection: extracted text with an injection pattern is flagged and reported by read_source, read_sources and search; an intake source is reported the same way; clean text is not flagged.
- [x] Preparer: an SVG saved as PNG is refused before any converter; a PNG declared as HEIC is refused; a matching PNG passes.
- [x] Preparer: ffmpeg inputs have `-protocol_whitelist file` directly before `-i`.
- [x] Preparer: a command that runs past its timeout is stopped and named.
- [x] Container: a start body over the bound is refused; a rendition that disappears does not crash the service; delete empties the work directory.
- [x] Container image: an SVG saved as PNG fails with the type check reason; a 25 MB PNG, a HEIC, a video with sound, a silent video and a scanned PDF are converted (run over HTTP on the built image as `node`). ImageMagick refuses SVG and the `@` path read; ffmpeg refuses an `http:` input.
- [x] Container e2e: `pnpm --filter @akasha/server e2e --fixtures <synthetic dir>` with six synthetic fixtures, all done.
- [x] HTML: `&constructor;` stays as written; `&#1114112;` and `&#xD800;` stay as written without throwing.
- [x] renditionOf: a text rendition is refused; a small PNG original is refused; the existing attach tests still pass.
- [x] CLI: a tool error with a token of a non-UUID owner is redacted; a bearer token is redacted; a long tool error is bounded.
