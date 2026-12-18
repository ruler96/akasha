# Search stays up on a brain of any size

**Status:** Building
**Tier:** 🔴
**Owner approval:** pending (urgent hotfix requested by the team lead on 2026-12-18; the owner is waiting)
**ADRs:** [0019](../../adr/0019-source-vectors-in-the-owner-database-behind-an-embedder-port.md) (amended)
**Not changing:** the scope clause, the owner database per owner, the embedder port, the lexical leg, the tool schemas except the added `vectorLeg` field on search output

## Problem

Production search fails with HTTP 500 (`Error 1101: Worker threw exception`) on every call, after about 5 seconds. `wrangler tail` reports that the Durable Object isolate exceeded its memory limit (128 MB). The hybrid leg loads every chunk vector of the owner into one Float32 matrix, and the load holds the base64 rows, the per-row Float32Arrays and the matrix at once.

## Goals

- Search memory is bounded by a page of chunks and the number of sources, not by the number of chunks.
- A failing or slow vector leg never fails the search: the lexical sources come back and the response says the vector leg is unavailable.
- Measured numbers at 50,000 and 100,000 chunks, in the PR and the ADR.

## Non-goals

- Vectorize or any new index (proposed in the PR, not built).
- A cache of decoded vectors. Latency is measured, not optimised.
- Other readers than the whole-brain scan (listed and measured in the PR body).

## Design

### Data flow

1. `hybridSearchSources` runs the lexical leg as before.
2. The vector leg embeds the query once and quantizes it to int8.
3. The scan reads `source_chunks` in pages of `VECTOR_SCAN_PAGE_ROWS`, keyset on rowid, with `scopeClause` in every page query. Each row decodes to int8 and scores against the query by a dot product. The best score per source is kept in a map.
4. The leg answers with the best `limit` sources. Reciprocal rank fusion runs as before.

### Interfaces

- `hybridSearchSources({ ..., vectorBudgetMilliseconds? })` returns `HybridSearchOutcome`: the search outcome plus `vectorLeg: VectorLegStatus` (`available` | `unavailable`).
- `VECTOR_SCAN_PAGE_ROWS` (2,048) and `VECTOR_LEG_TIME_BUDGET_MS` (3,000) in `libs/core/src/constants.ts`.
- `SourceVectorCache` keeps only the query vector cache.

### Failure handling

- The embedder throws, the scan throws (for example a size mismatch) or the budget expires: the vector leg answers no sources, the status is `unavailable`, the server logs one line without content and the search answers.
- The lexical leg throwing still fails the search (unchanged).

## Open questions → answers

| Question | Options | Owner's answer | Date       |
| -------- | ------- | -------------- | ---------- |
| Keep a decoded cache? | int8 cache under a byte budget, or none | Proposed: none in this PR, latency measured first; owner to confirm | 2026-12-18 |
| Heap instead of a map for top K? | min-heap over chunks, or per-source map then sort | Proposed: per-source map then sort, because a heap over chunks cannot de-duplicate sources; owner to confirm | 2026-12-18 |

## Test strategy summary

Red tests for the degrade path (throwing embedder, silent embedder past the budget), for paging (no page larger than the scan page), and for visibility across pages. A scale test at 50,000 and 100,000 chunks asserts the memory budget and prints the p50. Details in [test-plan.md](test-plan.md).
