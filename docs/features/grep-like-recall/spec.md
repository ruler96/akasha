# Grep-like recall

**Status:** In review
**Tier:** 🟡
**Owner approval:** approved 2026-12-17 (task brief)
**ADRs:** none
**Not changing:** scope rules (one SQL predicate, `scopeCondition`), the stored data, the export and restore shapes, the structured answer of `search` (only additive fields).

## Problem

The blind recall benchmark ([recall-benchmark](../../recall-benchmark.md)) scored 106/120 for akasha against 108/120 for raw files with grep, at 82.9 s against 52.8 s per question. The server answers in 8 ms: the time is model-side, in response size and number of turns. 8 of 13 misses were a detail in another source (grep shows every matching line of every file, search showed few sources and the protocol said read 1 to 3). 4 were temporal: an older version taken as current. Payloads: `search` median 8.2 KB, `tools/list` 26 KB, `status` 9 KB.

## Goals

- `search` format `compact`: one header per source, `<sourceId> · <box> · <date> · <title>`, then the passages around the matches (like `grep -C`), each labelled `@start-end` so `read_source` can continue from it, and a footer with counts, strategy, order, what was left out and how to get it. Structured returns the same passages as `windows`.
- `search` with `queries`: several searches in one call, merged and deduplicated, each hit saying which queries matched.
- `search` with `order`: relevance, newest or oldest by the original date of the source, the ingested date only when the original date is absent. The date shows on every hit; superseded sources and facts are marked in `search` and in `read_source`.
- Passages: about 400 characters before and after the evidence, cut at line boundaries, taken from the stored text of the already scoped source; overlapping passages merge up to a bound. At most 10 sources, 3 passages per source and 12,000 bytes of passage text, the first passage of every source before the second of any; the footer counts the sources and passages left out.
- Protocol: one multi-query compact search first; the passages are usually enough and `read_source` is for whole documents or cut passages; order newest for "current" questions; cite title and date.
- Lighter metadata: shorter tool descriptions, a cheap date schema, compact JSON, a `status` that lists only boxes with content.

## Non-goals

Semantic search; changing ranking; changing the structured default (clients that never read the protocol keep today's shape; the protocol tells agents to ask for `compact`).

## Design

### Data flow

`searchQueries` runs the existing AND-then-OR-prefix query once per query with the same scope predicate, then merges by source in code: score is the best of the queries, hits are deduplicated by kind and reference, `matchedQueries` is the union. The date order is computed in SQL (`sourceDate`, a `CASE` on `original_date IS NULL`) so the limit keeps the newest sources, and again in code when merging. `attachWindows` then reads the stored text of each source through the same scoped statement as `read_source` and cuts the passages; `formatCompactSearch` is a pure function of the windowed outcome.

### Interfaces

`search({ terms?, queries?, kind?, order = relevance, format = structured, limit })`: at least one of `terms` or `queries`; at most 8 queries of 200 characters. Source gains `sourceDate` and `supersededBy`; hit gains `isSuperseded` and `matchedQueries`. `read_source` gains `isSuperseded`.

### Failure handling

No term with letters or numbers in any query: the existing error. A restricted, archived or foreign box never reaches any format or order: the scope clause is the same statement for all of them.

## Open questions → answers

| Question | Options | Owner's answer | Date |
| -------- | ------- | -------------- | ---- |
| Default format | compact or structured | structured (compatibility); protocol asks for compact | 2026-12-17 |

## Test strategy summary

Core: ordering, merge, superseded, scope per order. Server: compact over the protocol, multi-query, order, scope matrix for restricted, archived and foreign owners in every format, byte budgets for `tools/list` and `status`.
