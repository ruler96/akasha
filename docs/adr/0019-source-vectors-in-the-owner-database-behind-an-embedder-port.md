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
