# Plan

- [x] Embedder answer parsed with `EMBEDDING_RESPONSE_SCHEMA`; mismatch is `Malformed`.
- [x] Vision, transcript and markdown answers parsed with schemas in `media-extractors.ts`.
- [x] Container upload answer and tile refusal parsed through `parsedOf`.

| Step | What breaks | Signal | Back out |
| --- | --- | --- | --- |
| Schema stricter than provider | Valid answers rejected | Media extraction tests red | Loosen the schema to the fields read |
