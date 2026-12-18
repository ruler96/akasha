# 0019. Source vectors live in the owner's database behind an embedder port

- Status: Proposed
- Date: 2026-12-18
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: the round-4 and round-5 blind runs (search recall is the ceiling), [ADR 0012](0012-query-guided-reading-and-passage-level-search.md), [ADR 0004](0004-one-durable-object-sqlite-database-per-owner.md)

## Context

About 25% of gold sources never reach the top 20 of the lexical search, and the lexical index cannot match paraphrases. A vector leg can fix that, but passage-level vectors do not fit one owner's database: about 76 thousand passages at 1024 dimensions would be about 312 MB as float32, and every query would scan all of them.

## Decision

- Vectors are per source, not per passage: one vector per source, from its title and the first `SOURCE_EMBEDDING_CHARACTERS` of its excerpts. 920 sources at 1024 dimensions is about 3.7 MB, and the evaluation scores sources.
- Vectors live in the owner's own database in `source_vectors`, with the same `domain`, `sensitivity` and `box_id` columns as `search_index`. Visibility is the existing `scopeCondition`, so a source is never ranked for a role that cannot read its box.
- Forget removes the vector with the source. A box move updates it with the other moved rows.
- The embedder is a port (`Embedder`): a model name and an `embed` function. Tests use a fake. Nothing in the repository calls a real embedder yet.
- Backfill fills the vectors of sources that lack one, at most `SOURCE_VECTOR_BACKFILL_LIMIT` per run. The alarm that runs it is not wired yet.
- Fusion of the lexical and vector rankings uses reciprocal rank fusion (`RECIPROCAL_RANK_FUSION_CONSTANT`). It is implemented as a pure function; the search path does not use it yet.

## Alternatives considered

| Option | Pros | Cons | Why not |
| ------ | ---- | ---- | ------- |
| Passage vectors in the owner's database | Finer recall | About 312 MB per owner at float32 and a full scan per query | Does not fit the Durable Object's memory |
| Vectorize with owner and box metadata | Built-in index | One index for all owners, so isolation rests on a metadata filter | Changes the isolation model of [ADR 0004](0004-one-durable-object-sqlite-database-per-owner.md), which needs its own decision |
| Embeddings computed by the client | No model call in the server | Every client must embed and keep vectors in sync | Pushes storage rules onto every client |

## Consequences

- A new append-only migration adds `source_vectors`. The migration test pins the last three entries.
- The owner's data has one extra vector per source. At 1024 dimensions in JSON text, that is a few megabytes per owner.
- A real embedder needs a separate decision: where it runs, its cost, and the data it may receive. Until then the vector leg is inactive.

## Evidence

- `libs/core/test/search-sources.test.ts` (backfill once, rank by similarity, hide a restricted box, drop on forget), `libs/core/test/hybrid-search.test.ts` (fusion and cosine ranking).

## Measured

- Gate on the 80 questions (questions and holdout, source-level recall, lexical baseline on the same archive): all_tokens recall@10 64.3 to 72.5, recall@20 74.7 to 79.1, MRR 0.501 to 0.589. any_token recall@20 fell from 65.0 to 55.5. proper_nouns MRR rose from 0.244 to 0.362.
- The recall@20 target of 90% is not met.
- Embedding the archive once used 920 source texts in about 29 batches of 32 with `@cf/baai/bge-m3`, roughly half a million tokens. Cost is well under US$0.01.
- The owner database limits bound parameters per statement. A fused id list of 80 to 100 ids failed in `IN (?, ...)`; a single `json_each` parameter fixed it.

## Revisit when

The recall gate on the local archive is measured, or a source count above a few thousand makes a per-query scan of all source vectors too slow.
