# Hybrid enrichment

**Status:** Building
**Tier:** 🔴 (owner isolation and the owner's box answer are touched; sensitive PR)
**Owner approval:** approved 2026-12-18 (the owner's decision: "hybrid: if the person uses an AI, it extracts as it goes")
**ADRs:** [0028](../../adr/0028-hybrid-enrichment-imports-queue-and-reads-hint-the-client.md)
**Not changing:** the intake of `remember` and `import_sources`, the proposed-fact review, the box selection storage and the approval page

## Problem

After the owner's first real import, about 2,466 sources had no facts in any box, `brief` came back empty and `pending_enrichment` reported 0 waiting. An import completed its queue row with an empty classification. The owner's "no restrictions" answer was also read as "restricted boxes stay out", because the protocol text described the reach of every role but the owner.

## Goals

1. Imported sources without facts wait in the enrichment queue, which serves thousands of items in bounded pages.
2. Reads of queued sources hint the client AI to classify what it is reading, a bounded number of hints per call, never for a box the connection cannot reach.
3. `brief` is useful with zero facts: recent sources per visible box, counts per box, the pending count and one enrichment line.
4. An owner connection that answers `all` sees every box after a passkey approval, and the text says so.

## Non-goals

- Server-side extraction: the client AI extracts, the server validates ([ADR 0002](../../adr/0002-client-ais-classify-the-server-validates.md)).
- Changing the search ranking or the hybrid retrieval, which track `fix/search-memory` owns.
- A cursor on `pending_enrichment`: the queue drains by submission.

## Design

### Data flow

1. `import_sources` runs the intake. The item's classification is passed only when it has people, facts, dates, commitments or relationships; otherwise the queue row stays pending.
2. A migration appended to `SCHEMA_MIGRATIONS` requeues the done rows of imported sources that have no facts, once per owner on wake.
3. `search`, `read_source` and `read_sources` call `enrichmentHintsOf`, which joins the returned source ids to the pending queue within the connection's scope, in result order, and keeps at most `ENRICHMENT_HINT_MAX_COUNT`.
4. `brief` reads `roleRecentSourcesStatement` (a window over the scoped sources, at most `BRIEF_SOURCES_PER_BOX` per box), `boxCountsStatement` and the pending count, all in SQL.
5. `set_connection_boxes` with `all` from an owner connection that is not already `all` returns an approval link; the approval stores `all`.

### Interfaces

- `enrichmentHints` in the content of `search`, `read_source` and `read_sources`: strings `enrichment: pending, call submit_enrichment for itemId <id>`.
- `brief` adds `recentSources` (`box`, `title`, `occurredAt`), `boxes` (counts) and `enrichment` (one line).
- `connection_setup` adds `allBoxesOption`.
- `CONNECTION_BOX_PROTOCOL` and `MEMORY_PROTOCOL` carry the owner text and the hint rule; the protocol block in `docs/connect-your-ai.md` is synced from `MEMORY_PROTOCOL`.

### Failure handling

- A hint query failure fails the read, like any other query in the handler; no partial result is returned.
- A migration failure stops the object's wake, as every migration does; the backfill is an `UPDATE` and is idempotent.
- An approval never consumed expires as today.

## Open questions → answers

| Question | Options | Owner's answer | Date       |
| -------- | ------- | -------------- | ---------- |
| Which order serves the queue? | oldest-first, newest-first | oldest-first, justified in ADR 0028 (existing contract; relevance comes from hints) | 2026-12-18 |
| Owner `all` without a passkey? | keep, passkey once | passkey once, with the owner text in the option | 2026-12-18 |

## Test strategy summary

Red tests first: `apps/server/test/enrichment-queue.test.ts`, `apps/server/test/owner-selection.test.ts`, `libs/core/test/enrichment-backfill-migration.test.ts`. The suites `pnpm --filter` for server and core run green; the docs gate guards the protocol block and the ADR index.
