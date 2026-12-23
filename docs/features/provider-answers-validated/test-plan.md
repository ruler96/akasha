# Test plan

- [x] Embedder answer that is not an object is `Malformed` (`apps/server/test/source-embedder.test.ts`).
- [x] Embedder answer whose `data` is not a list is `Malformed` (same file).
- [x] Vision answer whose content is not text throws the malformed message (`apps/server/test/media-vision.test.ts`).
- [x] Document conversion that is not a list throws the malformed message (same file).
- [x] Container upload answer without a byte count is transient (`apps/server/test/adapters/media-preparation-adapter.test.ts`).
- [x] Container tile refusal with a non-JSON body is transient (same file).
- [x] Container tile refusal with a reason throws that reason (same file).
