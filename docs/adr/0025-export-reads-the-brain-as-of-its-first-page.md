# 0025. The export reads the brain as of its first page, in pages of 1000 records, with a resumable partial file

- Status: Accepted
- Date: 2026-12-18
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [ADR 0010](0010-import-provenance-and-media-in-r2.md) (the export is the restore format), [ADR 0017](0017-cli-behaviour-in-bare-containers.md), [ADR 0015](0015-media-text-extraction-as-durable-jobs.md) (extraction keeps writing while a brain is used)

## Context

An owner exported a brain of about 2,500 sources and 1,000 media files while the server backfilled extraction and embeddings. The run took about 19 minutes and failed with `Export is incomplete: received 219508 records, the server announced 218373`.

The export pages each record kind by `rowid` (`exportPage` in `libs/core`). The totals come from a `COUNT(*)` taken on the first page, and every later page reads the live tables. Rows written after the first page have higher `rowid`s, so they are exported too, and the received count grows past the announced one. Any write during the run causes the failure.

Speed: 218,035 records took 2,181 pages of 100. Measured in process on a synthetic brain of that size, the SQL and JSON work for all pages takes under a second (`libs/core`, node:sqlite, 225 pages of 1000 take about the same). In production the run took about 19 minutes, about 0.5 s per page, so the time is the round trip of each `export_records` call, not the database. Source chunk vectors are not in the export: `EXPORT_TABLES` lists the record kinds and none of them is a vector table ([ADR 0019](0019-source-vectors-in-the-owner-database-behind-an-embedder-port.md) keeps vectors in the owner database and they can be recomputed).

Durable Object SQLite cannot hold a transaction open across requests, so the server cannot freeze the brain for the length of a paged export.

## Decision

- The first page takes a mark per record kind: the largest `rowid` of its table. The cursor carries the marks with the position. Every page returns only rows with `rowid` at or below the mark of their kind, and the first page's counts are `COUNT(*)` over the same rows and join (`WHERE rowid <= mark`). The announced counts and the exported records describe the same set.
- A page holds up to 1000 records (`EXPORT_MAX_LIMIT`, the CLI's `EXPORT_PAGE_LIMIT`). The byte budget of 512 KiB per page is unchanged, so a page with long source text still ends early.
- The format does not change: the record shapes, the file layout and the manifest are the same, so no version bump and no new import path. A cursor issued before this change has no marks and is refused with `Invalid export cursor`; cursors are not kept.
- The CLI appends each received page to `<directory>.partial.jsonl` (mode `600`), one JSON page per line, before it asks for the next one. `akasha export --resume` reads the pages back and continues from the last cursor, so a failed run keeps its progress; a run without `--resume` removes the file and starts over. A torn last line (a crash mid-write) is cut off when the file is read, and a line that cannot be read is refused with a message that does not echo its content. The partial file is removed once every page is received, whatever happens to the export after that.
- The count check stays. Records deleted while an export runs make it fail with the existing message; the partial file is removed with it, and the owner runs the export again.

## Alternatives considered

| Option | Pros | Cons | Why not |
| ------ | ---- | ---- | ------- |
| Accept growth and let the count check tolerate it | One line | The export is not a point in time: a source written during the run and its facts can be exported without the rest that was written with them; the check then means nothing | Breaks the restore promise of [ADR 0010](0010-import-provenance-and-media-in-r2.md) |
| Freeze the brain while exporting | Exact | A Durable Object cannot hold a transaction across requests; blocking writes would stop the backfill for the whole run | Not available in the platform |
| One call for the whole brain | No cursor | 218k records are far above the 1 MiB body limit of an MCP response | Does not fit |
| Keep the 100-record page and add concurrency | No format change | Pages are ordered by cursor, so parallel reads need the ranges first | Larger pages remove 90% of the round trips with no new protocol |
| Export only the marks' rows through a separate table or log of writes | Exact changes | A change log for every write path, in a 🔴 storage change | More moving parts than the cursor needs |

## Consequences

- An export is the brain as of its first page. A row written later is left for the next export; a row that existed at the first page and is updated later shows its newer values on the pages not yet read.
- Resuming keeps the snapshot of the run that wrote the partial file, so a record forgotten after that run is still in a resumed export. The default run starts over, so the owner chooses between the two; the docs say so.
- A row updated after the mark can point (through `superseded_by` or a source id) at a row written after the mark. That row is not in the export, so restore refuses the batch whole, loudly, instead of restoring a dangling reference. This is rare and the owner re-exports.
- A 218k-record export is about 225 calls instead of about 2,200.
- Partial files hold the owner's records in plain text for as long as they exist. They are mode `600`, in the directory beside the destination, and are removed on success.
- Deleting records while an export runs fails the count check. The owner runs it again; the partial file is gone by then.
- SQLite reuses the `rowid` of the newest row once that row is deleted. If the owner deletes it and writes a new row while an export runs, the new row takes the old `rowid`, is exported, and the counts still match. Deletes during an export are rare; the snapshot is exact for inserts and updates only.
- A partial file belongs to the run that wrote it and is not bound to a server, token or brain; `--resume` trusts the file the owner names. It is opened without following links, and a torn last line is repaired by a rename, so a crash cannot lose the pages already written.
- A failure after the last page is received (writing the folder, a media download) removes the partial file. The records are already in the folder, and a re-run fetches them again.

## Evidence

- `libs/core/test/export-records.test.ts`: "keep out the records written after the first page, so the counts still hold" (red before this change).
- `apps/server/test/export-records.test.ts`: "exports the brain as of the first page while it keeps being written to" (red before this change, through the tool).
- `tools/cli/src/export-command.test.ts`: "keeps every page it received on disk and resumes from the last one after a failed page" (red before this change), and the existing count and cleanup tests.
- Benchmark, synthetic brain of 218,035 records (43,600 entities, each with a source, evidence, alias and fact; 35 boxes): 2,181 pages at 100 per page took 753 ms before, 225 pages at 1000 take 820 ms after, measured in process with `exportPage`.

## Revisit when

- Deletes during an export become a common case: then a tombstone table or an `as of` delete mark is worth its cost.
- Per-call latency of the MCP route changes: the page size is the lever.
- The platform gains a read snapshot across requests: the marks can be replaced by it.
