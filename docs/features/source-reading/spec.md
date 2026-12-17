# Source reading and grouped search

**Status:** Building
**Tier:** 🟡
**Owner approval:** pending
**ADRs:** [0008](../../adr/0008-boxes-and-relationships-inside-one-owner.md)
**Not changing:** scope rules (role, boxes, selection, restricted), the export and restore record shapes, the stored text of a source.

## Problem

A benchmark on real data (12 questions, blind judge) scored 22/24 for an agent that used only akasha against 23/24 for one reading the raw files, in about 129 s against 74 s per question. Both misses were retrieval misses: the details were in the stored text, but `search` returns isolated lines and nothing reads a whole source.

## Goals

- `read_source`: one visible source by character window.
- `search`: results grouped by source, title hits, an AND-then-OR-prefix strategy.
- A protocol that tells the client to read the best sources before answering and how to answer "what is pending".
- CLI batch calls (import, restore, export) that cannot time out at 20 s.

## Non-goals

Semantic or vector search; changing the fact or commitment model; reading media bytes.

## Design

### Data flow

`search` runs the AND query; below three sources it runs OR with prefixes (`term*`, terms of four or more characters) and reports `strategy`. Rows are grouped by source in SQL (window functions), at most five lines per source, with the FTS5 snippet and the span start of the line. Titles are index rows of kind `title`, written at intake and restore and backfilled by a new last migration.

`read_source` loads the source through the same scope condition as every other read, plus its media list and stored text, and returns a window of at most 20000 characters with `nextOffset`.

### Interfaces

`search` returns `{ strategy: all_terms | any_term_prefix, sources: [{ sourceId, title, box, originalDate, ingestedAt, score, hits: [{ kind, reference, snippet, position }] }] }`. `read_source({ sourceId, offset?, limit? })` returns `{ sourceId, title, box, mediaType, originalDate, occurredAt, ingestedAt, url, supersededBy, media, text, offset, length, nextOffset }`, wrapped as untrusted content. `position` is the character offset of the line, usable as `offset`.

### Failure handling

A source outside the scope and an unknown id both answer the tool error `Source not found`. Reads are audited by count with the tool name, never the id or the text. The CLI gives `import_sources`, `restore_records` and `export_records` 120 s and every other call 20 s.

## Open questions → answers

| Question | Options | Owner's answer | Date |
| -------- | ------- | -------------- | ---- |
|          |         |                |      |

## Test strategy summary

Core (node SQLite): grouping, titles, strategy, prefix, caps, box leakage, migration backfill, page windows, scope matrix. Server: tool wiring, untrusted wrapping, audit, other owner's id, protocol text. CLI: timeout per tool.
