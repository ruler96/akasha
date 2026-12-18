# Search latency on the owner's brain

**Status:** Building
**Tier:** 🟡
**Owner approval:** pending (team lead request, owner waiting on search latency)
**ADRs:** [0019](../../adr/0019-source-vectors-in-the-owner-database-behind-an-embedder-port.md) (amended)
**Not changing:** the scope clause (still in SQL for every read), the owner database per owner, the embedder port, the time budget

## Problem

Production search answers in 1.0 to 2.4 s on the owner's brain (about 18,800 chunks). The vector leg streams every chunk again on each search, and each search also waits for the query embedding. The owner needs p50 under 500 ms. A search can also be repeated with new questions, and each new question costs an embedding call and a scan, with no limit.

## Goals

- A warm search on an owner-sized brain reads no stored vectors: the int8 chunk cache answers.
- Above the byte budget, the scan streams as before.
- The search result reports where the time went: lexical, embedding and vector milliseconds.
- A search past the owner's window limit is refused with a retry time.

## Non-goals

- Changing the embedder or the lexical leg.
- A cache that is shared across owners.

## Design

- `VECTOR_CACHE_BYTE_BUDGET` (24 MiB) caps the int8 values. The cache is keyed by a fingerprint of the model's chunks and rebuilt when the fingerprint changes.
- The visible chunk row ids come from the owner database with `scopeClause`, as one JSON array; the cached scoring looks up each row's slot.
- The search tool checks `read_audit` for `SEARCH_RATE_LIMIT` searches in `SEARCH_RATE_WINDOW_MS` before it runs.
- `timings` on the search outcome: `lexicalMilliseconds`, `embeddingMilliseconds`, `vectorMilliseconds`.

## Open questions → answers

| Question | Options | Owner's answer | Date |
| -------- | ------- | -------------- | ---- |
| Rate limit scope | every search, or only searches with new questions | Every search, because the count must come from the audit table and a cached question costs nothing; owner to confirm | 2026-12-18 |

## Test strategy summary

Red tests for the cache (no stored-vector reads on a repeated search, invalidation after a backfill, no hidden chunks from a cache filled by a wider scope, streaming above the budget), for the timings, and for the server rate limit. Scale bench at 18,800, 50,000 and 100,000 chunks. See [test-plan.md](test-plan.md).
