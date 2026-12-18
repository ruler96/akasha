# Export of a live brain

**Status:** In review
**Tier:** 🔴 (reads every owner record; the design is recorded in ADR 0025)
**Owner approval:** pending
**ADRs:** [0025](../../adr/0025-export-reads-the-brain-as-of-its-first-page.md)
**Not changing:** the record shapes, the export folder layout, the manifest, the import and restore paths, the owner-only role check and the read audit.

## Problem

`akasha export --out <dir>` on a brain that is being written to failed after 19 minutes with "received 219508 records, the server announced 218373". Pages read the live tables, so rows written after the first page were exported and the totals no longer matched. The run also took about 2,200 calls of 100 records; the server spends under a second on them, so the round trips dominate.

## Goals

- An export is consistent with its own first page: the records it sends are the records its totals announce, whatever is written meanwhile.
- A 218k-record export takes about 225 calls instead of about 2,200.
- A failed export keeps the pages it received and a re-run continues from the last one.

## Non-goals

- Restoring deleted records during an export. Deletes make the count check fail and the run is repeated.
- Vectors. They are not exported and stay that way.
- Parallel page reads.

## Design

### Data flow

1. First page (cursor absent): the server takes a mark per record kind (the largest `rowid`), counts the rows at or below each mark, and returns the first page of rows at or below the marks. The cursor carries the position and the marks.
2. Later pages: the cursor's marks bound every query, so rows written after the first page are never read.
3. CLI: each page is appended to `<dir>.partial.jsonl`. When the last page is in, the CLI checks the counts, writes the folder, and removes the partial file. A failure before the last page leaves the partial file; a re-run reads it back and continues.

### Interfaces

- `export_records`: the cursor is opaque and carries marks; `limit` is at most 1000 (was 200). The format of the page is unchanged.
- CLI: `akasha export --resume` continues from `<dir>.partial.jsonl`; without it a run starts over and removes that file.

### Failure handling

| Failure | Result |
| ------- | ------ |
| A page request fails | The run stops; the partial file keeps the pages received; a run with `--resume` continues |
| A torn last line | Cut off when the file is read; the next page is written after the last complete line |
| A line that cannot be read | Refused with a fixed message; the content is not echoed; a run without `--resume` starts over |
| Records deleted during the run | The count check fails; the partial file is removed; re-run starts over |
| The folder is not writable or a record is refused by the writer | The partial file is removed; nothing is written to the destination |
| A cursor from before this change | Refused with `Invalid export cursor`; the export starts over |

## Open questions → answers

| Question | Options | Owner's answer | Date |
| -------- | ------- | -------------- | ---- |
| Freeze writes or snapshot with marks? | Freeze, marks, accept growth | Marks (ADR 0025); the lead's brief asked for a design that keeps the export restorable | 2026-12-18 |
| Should vectors be exported? | Yes, no | They are not exported today and are not part of the format | 2026-12-18 |

## Test strategy summary

Red first: the core, server and CLI tests named in [test-plan.md](test-plan.md). The timing comparison is the benchmark recorded in ADR 0025.
