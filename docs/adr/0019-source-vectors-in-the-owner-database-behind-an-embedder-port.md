# 0019. Source chunk vectors live in the owner's database behind an embedder port

- Status: Accepted
- Date: 2026-12-18
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: the round-4 and round-5 blind runs (search recall is the ceiling), [ADR 0012](0012-query-guided-reading-and-passage-level-search.md), [ADR 0004](0004-one-durable-object-sqlite-database-per-owner.md)

## Context

About 25% of gold sources never reach the top 20 of the lexical search, and the lexical index cannot match paraphrases. A vector leg can fix that. Vectors from a source's title and leading text miss answers buried deep in long sources, so the vectors are per chunk of the full text. Passage-level vectors stored as float32 would be about 312 MB per owner, which does not fit one Durable Object.

## Decision

- Each source's full text (title first) is split into chunks of `SOURCE_CHUNK_CHARACTERS` (1,800) with `SOURCE_CHUNK_OVERLAP_CHARACTERS` (200) overlap. A source scores by its best chunk.
- Vectors are int8 quantized and unit-normalised, stored as base64 text in `source_chunks`, with the same `domain`, `sensitivity` and `box_id` columns as `search_index`. Visibility is the existing `scopeClause`, so chunks of an invisible box are never scanned.
- The scan is brute force over the visible chunks of the current model. The stored vectors decode once into one `Float32Array` per owner, kept in memory by the Durable Object. A fingerprint of the chunk rows (count, newest row, sum of row ids) refreshes it after a backfill or a forget. Visibility is still the scope clause, so only visible chunks are scored.
- The vector leg embeds the question when the search tool gets one, and the raw terms joined otherwise.
- Forget removes the chunks with the source. A box move updates them with the other moved rows.
- The embedder is a port (`Embedder`): a model name and an `embed` function. Tests use a fake. The server uses `@cf/baai/bge-m3` on Workers AI. There is no switch: hybrid search is always on. Tests and the e2e worker override the port with a hashing embedder.
- Backfill embeds `SOURCE_BACKFILL_SOURCES_PER_ALARM` (10) sources per alarm and re-arms while the alarm is full. Batches are `EMBEDDING_BATCH_SIZE` (32) texts.
- Fusion of the lexical and vector rankings uses reciprocal rank fusion (`RECIPROCAL_RANK_FUSION_CONSTANT`). The vector leg always returns up to the limit, so a search can list sources whose text does not match the terms. Tests assert that hidden sources stay out, not that results are empty.

## Alternatives considered

| Option | Pros | Cons | Why not |
| ------ | ---- | ---- | ------- |
| Source-level vectors from title and leading text | One row per source | Misses answers deep in long sources | Measured: recall@20 stayed under 80% |
| Passage vectors as float32 | Finer recall | About 312 MB per owner and a full scan per query | Does not fit the Durable Object's memory |
| Vectorize with owner and box metadata | Built-in index | One index for all owners, so isolation rests on a metadata filter | Changes the isolation model of [ADR 0004](0004-one-durable-object-sqlite-database-per-owner.md) |
| Embeddings computed by the client | No model call in the server | Every client must embed and keep vectors in sync | Pushes storage rules onto every client |

## Consequences

- A new append-only migration adds `source_chunks`. The migration test pins the last three entries.
- About 4,900 chunks for the local archive of 920 sources. Stored int8 base64 is about 6.7 MB for that archive.
- A real embedder costs about 2.3 million input tokens for the archive at about US$0.0118 per million, so roughly US$0.03 for a full backfill.

## Evidence

- `libs/core/test/source-chunks.test.ts` (chunking, quantized scoring), `libs/core/test/search-sources.test.ts` (backfill once, rank by best chunk, deep chunk found, hide a restricted box, drop on forget), `libs/core/test/hybrid-search.test.ts` (fusion and cosine ranking).

## Measured

- Gate on the 80 questions (questions and holdout, source-level recall, all_tokens): lexical baseline recall@20 74.7, MRR 0.501; source-level hybrid recall@20 79.1, MRR 0.589; chunk-level hybrid recall@20 81.6, MRR 0.631. any_token recall@20 fell from 65.0 to 51.9 with chunks. The recall@20 target of 90% is not met.
- Brute-force scan over 4,929 chunks inside workerd, 1,004 hybrid searches: p50 8.0 ms, p95 13.0 ms with the cached matrix. Before the cache, the Node scan decoded every row per query: p50 194.5 ms, p95 200.5 ms.
- Chunks with the question embedded: all_tokens recall@10 75.8, recall@20 85.8, MRR 0.652. With the float query, after the cache: recall@10 75.2, recall@20 85.2, MRR 0.654.
- Archive re-embedding at chunk level finished in about 60 seconds, 92 alarm runs of 10 sources each.
- The owner database limits bound parameters per statement. A fused id list of 80 to 100 ids failed in `IN (?, ...)`; a single `json_each` parameter fixed it.

## Revisit when

The recall@20 gate of 90% is reached, or the chunk count grows past about 20,000 and the per-query scan exceeds the latency budget. Then consider a pre-decoded in-memory cache or a coarse first pass.

## Amendments

- 2026-12-18: the decision shipped (`libs/core/src/source-vectors.ts`, `libs/core/src/hybrid-sources.ts`, `apps/server/src/source-embedder.ts`, model `SOURCE_EMBEDDING_MODEL` in `apps/server/src/constants.ts`), so the status moved from Proposed to Accepted. The migration test now pins the last five entries, with `source_chunks` last (`libs/core/test/verification.test.ts`).
- 2026-12-18 (search memory bounded): the Durable Object no longer keeps a Float32 matrix of every chunk. The bullet that says the vectors "decode once into one `Float32Array` per owner" and the fingerprint refresh are superseded. A search pages `source_chunks` through the owner database in pages of `VECTOR_SCAN_PAGE_ROWS` (2,048 rows, keyset on rowid), with `scopeClause` in each page query, quantizes the query once to int8, scores int8 dot products, and keeps the best score per source (memory is O(page + sources), not O(chunks)). The vector leg runs under `VECTOR_LEG_TIME_BUDGET_MS` (3,000 ms); when it throws or times out, the search answers with the lexical sources and `vectorLeg: unavailable`. Sizes: a 1,800-character chunk is about 1 KB stored as int8, and a Float32 matrix would be 4 KB per chunk. Estimated brain: about 3,500 sources at the measured 5.4 chunks per source, so about 19,000 chunks (about 77 MB as Float32 and about 180 MB transient at load time, above the 128 MB isolate limit, which matches the production failure). Measured in Node 24 with synthetic vectors, after a forced GC at each page: peak live memory 5.4 MiB at 50,000 chunks and 5.6 MiB at 100,000 chunks (`libs/core/test/source-vectors-scale.test.ts` asserts under 64 MiB); search p50 192 ms at 50,000 chunks and 380 ms at 100,000 chunks. The streaming scan is about 25 times slower than the cached Float32 matrix measured above; a byte-budgeted int8 cache (24 MB, never Float32) is the next step if the latency matters, not built here. Past about 100,000 chunks the next step is Cloudflare Vectorize behind the existing `Embedder` and vector port, with the owner id as a metadata filter only after the isolation model is reviewed against [ADR 0004](0004-one-durable-object-sqlite-database-per-owner.md).
- 2026-12-18 (search latency): the owner's brain fits the byte budget, so a search reads the chunk vectors once per Durable Object lifetime and per fingerprint. `SourceVectorCache.chunks` holds the int8 values of the model's chunks in one `Int8Array` capped at `VECTOR_CACHE_BYTE_BUDGET` (24 MiB, about 24,000 chunks at 1,024 dimensions). The fingerprint (model, count, newest row, sum of row ids) invalidates it. Each search still takes the visible row ids from the owner database with `scopeClause` (one JSON array, bounded by the cache budget), so visibility stays in SQL. Above the budget the scan streams as before. Measured in Node 24 with synthetic vectors: the owner-sized brain of 18,800 chunks has a warm p50 of 26 ms (cold first search 104 ms, cache 24.4 MiB peak); 50,000 and 100,000 chunks stream with p50 220 ms and 411 ms. Each search also reports `timings` (lexical, embedding and vector milliseconds) in its result. A search is refused when the owner has run `SEARCH_RATE_LIMIT` (60) searches in `SEARCH_RATE_WINDOW_MS` (60 s), counted from `read_audit`, because each distinct question costs one embedding call and one scan.
- 2026-12-18 (search latency, review fixes): `source_chunks` has no AUTOINCREMENT, so after a forget a new chunk can reuse the row ids of the forgotten ones, and a fingerprint of count, newest and sum of row ids can repeat. The cached scan therefore checks, for every visible row, that the cached source id of its row id equals the stored one; on any mismatch the cache is dropped and the search streams. The cap counts `VECTOR_CACHE_CHUNK_OVERHEAD_BYTES` (128) per chunk on top of its dimensions. A cold load is shared by concurrent searches. Timings are returned to the owner role only. Known limits: a search is counted in `read_audit` only after it succeeds, so failed searches are not counted and a concurrent burst can pass the limit by a few calls.
- 2026-12-18 (search cache invalidation): a re-embed can reuse the row ids and the source id of its chunks, so the fingerprint and the source id check cannot see it. The Durable Object drops the chunk cache (`invalidateChunkCache`) after every alarm that backfills or extracts media, after a forget, and on delete-all. A load that started before an invalidation does not store its result.
- 2026-12-18 (search round trip): every search used to arm the Durable Object alarm for now, so each search woke the alarm, which backfills sources and runs media slices before the next request could run. A search now arms it only when `hasUnembeddedSources` finds a source with no chunks.
