# Query-guided reading

**Status:** Building
**Tier:** 🟡
**Owner approval:** approved 2026-12-17
**ADRs:** [0012](../../adr/0012-query-guided-reading-and-passage-level-search.md)
**Not changing:** the default output and ranking of `search` when every term shares a line or too few sources match; the scope predicate; the schema

## Problem

The traced 80-question blind run had 21 failed answers; 17 were READING failures with the gold source already returned by `search`: 9 needed 2 to 5 sources and the agent opened 1 or 2, 5 answered from the snippet, 4 read a 26 to 37 thousand character source only at offset 0 (pages are 20 thousand). 3 more were INDEX failures: every query term is in the gold text but on different lines, and `search` ANDs terms within one line.

## Goals

- `read_source` with `query` returns the matching passages of the whole source with their offsets, the total length and where the other matches are.
- `read_sources` does the same for up to 6 sources in one call, each with title, box, date and superseded mark, under a byte budget with explicit left-out counts.
- `search` matches every term inside a passage of nearby lines of one source before the any-term fallback.
- The memory protocol tells the agent to open the top sources with the question's terms and never answer details from a snippet.

## Non-goals

- Changing `search` ranking or output when strict or any-term matching already serves the query.
- A new index or a Durable Object migration.

## Design

### Data flow

`read_source` and `read_sources` load the source through the existing scoped statement, fold the text keeping offsets, find every match of every term (whole word under 4 letters, word prefix from 4), grow each match into a window of context cut at line breaks, merge overlaps (never past a bound), keep windows by distinct terms then position until the byte budget, and return them in position order with the offsets of the matches left outside.

`search` runs the strict query; when it finds fewer sources than the fallback minimum it reads the excerpt positions of each term from the existing FTS rows, keeps the sources where one span holds every term, and returns them first, then the any-term sources.

### Interfaces

`read_source` gains `query?: string | string[]`. New `read_sources({ sourceIds (1 to 6), query })`. A source that is invisible or unknown answers `{ sourceId, error: "Source not found" }`, identical for both. Audit counts sources read.

### Failure handling

An empty query (only linking words) is a tool error. A window larger than the budget is left out and its matches appear in the map.

## Open questions → answers

| Question | Options | Owner's answer | Date |
| -------- | ------- | -------------- | ---- |
| Passage match by a new index or by existing rows | new table with backfill, existing FTS rows | simplest correct one | 2026-12-17 |

## Test strategy summary

Unit tests for terms, windows, merging and bounds; core tests for scope matrices of both reading tools and passage search; server tests through the real MCP route including other owners; protocol doc block.
