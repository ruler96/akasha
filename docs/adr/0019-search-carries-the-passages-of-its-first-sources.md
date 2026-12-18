# 0019. Search carries the passages of its first sources

- Status: Proposed
- Date: 2026-12-18
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: the `recall-eval` classification of the blind three-arm run (triad-1), [ADR 0012](0012-query-guided-reading-and-passage-level-search.md)

## Context

In the blind run of 80 questions, akasha failed 19 answers at least partially. Telemetry classified 13 of them as reading failures: in 6 the agent never opened the source that held the answer, and in 8 it opened the source and still missed the detail. Search returns the best lines of each source as snippets, so every answer that depends on a passage needs a second call that the agent often skips.

## Decision

- `search` returns, for its first `SEARCH_PASSAGE_SOURCES_COUNT` (2) sources, the passages of the whole text that hold every search term, in the same shape and with the same offsets as `read_source` with a query. Each of those sources gets an equal share of `SEARCH_PASSAGES_BUDGET_BYTES` (16,000). Other sources carry `passages: null`. A source whose matches never fall in one passage carries an empty list.
- Ranking, strategy and the snippets are unchanged.
- The memory protocol says that the first sources of a search come with their passages, and keeps the rule to read the 2 to 4 top sources with the question's terms before answering in detail.

## Alternatives considered

| Option | Pros | Cons | Why not |
| ------ | ---- | ---- | ------- |
| Passages for every source | Nothing to read afterwards | Output grows with the result size, most of it unread | Two sources cover the ranking the evaluation measures at its top |
| More sources with passages, or a larger budget | More coverage per call | More tokens per search on every call | Left for a later round if the top two still leave reading failures |
| Reshape search output (compact lines or windows) | Smaller output | Measured lower in two earlier rounds | Adds content instead of reshaping it |

## Consequences

- Search output grows by at most 16,000 bytes per call.
- The read audit keeps counting sources as before; passages from search are not logged separately.
- The top two sources are read whole-text for the query terms, so each search reads at most two sources in full. Sources are capped by the same per-term row cap as passage search.

## Evidence

- `libs/core/test/search-sources.test.ts` (passages on the first two sources only), `apps/server/test/source-tools.test.ts` (passages in the same call).
- Ranking is unchanged, so `recall-eval search` recall and MRR must match the previous run exactly. The benchmark effect is measured only by the blind run.

## Revisit when

A blind rerun still shows reading failures on sources that search returned as first or second, or when search output size becomes a cost for clients.
