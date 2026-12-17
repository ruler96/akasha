# 0012. Query-guided reading and passage-level search

- Status: Accepted
- Date: 2026-12-17
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: the `recall-eval` classification of an 80-question traced blind run, [ADR 0010](0010-import-provenance-and-media-in-r2.md)

## Context

Of 21 failed answers, 17 were reading failures with the gold source already returned by `search`: the agent opened too few sources (9), answered from the snippet (5) or read a 26 to 37 thousand character source only at offset 0 while pages are 20 thousand (4). Three more were index failures: every term was in the gold text, on different lines, and `search_index` rows are lines, so AND needs every term in one row.

## Decision

- `read_source` takes an optional `query` (a sentence or a list of terms). With it the answer is the matching passages of the whole text, each with its offset, plus the total length, the match count and the offsets of the matches left outside. Without it nothing changes.
- `read_sources({ sourceIds (at most 6), query })` returns the same per source with title, box, dates and `supersededBy`. A source that is invisible or unknown answers `{ sourceId, error: "Source not found" }`; both go through the same scoped statement as `read_source`, so there is no oracle. The `supersededBy` id is returned only when the successor is readable under the same scope, otherwise null, so a successor above the reader's sensitivity is no oracle either. A query is refused when it has more than `TERMS_MAX_COUNT` distinct terms. Each source gets an equal share of a total byte budget, computed from the number of ids asked, not the number found.
- Matching folds accents and case keeping offsets, uses whole words under 4 letters and word prefixes from 4, ignores linking words. Windows of 400 characters around each match are cut at line breaks when a break is within 200 characters, merged when they overlap and never merged past 2000 characters. Windows are kept by distinct terms, then position, until the byte budget; the answer is in position order with `passagesLeftOut` and the offsets of the other matches (at most 50).
- `search` keeps its strict query. When it finds fewer than the fallback minimum, it reads the excerpt positions of each term from the same FTS rows, with the same scope clause, and keeps sources where one span of 1500 characters holds every term. Those sources come first under the new strategy `passage_terms`, followed by the any-term sources. When no source qualifies, the answer is exactly what it was.
- The memory protocol asks for `read_sources` on the 2 to 4 top sources with the question's terms, `read_source` with a query for long sources, and never answering details from a snippet.
- The audit counts sources read, never ids or queries.

## Alternatives considered

| Option | Pros | Cons | Why not |
| ------ | ---- | ---- | ------- |
| A passage table with a Durable Object migration and backfill | One FTS query per search | A schema version, backfill of every owner, duplicated text and deletion paths for forget, restore and import | The per-term position query over the existing rows is correct, bounded and needs no migration |
| Windows of K lines | Matches the index unit | Lines vary from a few to thousands of characters | A character span is stable and the evidence already stores character offsets |
| Raise `read_source` page size | No new tool | 37 thousand characters per call, and still reads the wrong part | The match is what matters, not the page |
| Change `search` to return passages by default | One call | The default output and ranking are the measured best | Kept; reading is a separate step |

## Consequences

- No schema change, no migration, no rollback beyond reverting the commit.
- Passage search costs one indexed query per term, each capped at 2000 rows; a very common term in a large brain may miss a source beyond the cap.
- `search` can answer `passage_terms` where it answered `any_term_prefix`; clients that switch on `strategy` must know the new value.

## Evidence

- `libs/core/test/read-source.test.ts`, `libs/core/test/search-sources.test.ts`, `apps/server/test/source-tools.test.ts`.
- The run that motivated it: `recall-eval classify` on 80 traced questions.

## Revisit when

A blind rerun still shows reading failures, or a brain grows until the per-term cap drops real sources.
