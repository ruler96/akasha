# 0028. Hybrid enrichment: imports wait in the queue, reads hint the client AI to classify what it reads, and an owner connection can reach every box after a passkey

- Status: Accepted; amends [ADR 0009](0009-per-connection-box-selection-and-passkey-approval-for-restricted-boxes.md) for the owner's `all` answer and the protocol text
- Date: 2026-12-18
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [ADR 0010](0010-import-provenance-and-media-in-r2.md) (import shares the remember intake), [ADR 0002](0002-client-ais-classify-the-server-validates.md) (the client AI classifies, the server validates), [ADR 0008](0008-boxes-and-relationships-inside-one-owner.md)

## Context

The owner's first real use failed. He imported about 2,466 sources, and every box showed 0 facts, `brief` came back empty and `pending_enrichment` reported 0 waiting. The import ran the same intake as `remember`, and the import always passed its item as the classification. An item with no people, facts or commitments therefore completed its queue row with an empty classification, so nothing waited for an AI to extract facts.

The owner also saw "no restrictions" answered as "the restricted boxes stay out". The protocol said option 1 means "all non-restricted boxes this role allows", which is the reach of every role but the owner. ADR 0009 says an owner's `all` includes restricted boxes, and the code does that, but the text misled the AI.

The owner chose: "hybrid: if the person uses an AI, it extracts as it goes". The queue has to scale to thousands of sources, and `brief` has to be useful before any fact exists. The brain Durable Object has a 128 MB limit and already died on search at this size.

## Decision

1. **An import without content to classify stays queued.** The owner import passes its item as the classification only when it carries people, facts, dates, commitments or relationships. Only a classification that carries content completes the queue row.
2. **Existing imports are queued again on deploy.** `ENRICHMENT_BACKFILL_SCHEMA_SQL` is appended to the append-only migration list ([ADR 0008](0008-boxes-and-relationships-inside-one-owner.md)): every queue row that is done, belongs to a current imported source (`external_reference` set, not superseded, not flagged for injection) and has no fact, relationship, commitment or date goes back to pending. Each owner's object applies it on its next wake ([ADR 0004](0004-one-durable-object-sqlite-database-per-owner.md)).
3. **The queue is served oldest-first, paged by `limit`.** `pending_enrichment` keeps its order by `queued_at`, which uses the `queue_by_status` index and needs no sort. Submitting an item removes it from the pending set, so the next page is the next item; the queue drains without a cursor. The order is oldest-first because it is the existing contract and matches the order the owner imported. Relevance is served by the hints below, not by the queue order.
4. **Reads hint, bounded and scoped.** `search`, `read_source` and `read_sources` add `enrichmentHints` to their result: one line per queued source in the result, `enrichment: pending, call submit_enrichment for itemId <id>`. At most `ENRICHMENT_HINT_MAX_COUNT` (3) hints per call, in the order of the result. The hint query is the one `submit_enrichment` uses (`roleQueuedSourcesStatement`), so a hint never names a source in a box the connection cannot write to or read. A superseded version and a source flagged for injection are never hinted, never served by `pending_enrichment`, never counted as pending, and never requeued by the backfill. The brief's recent sources are read per box through the index `sources_by_box_ingested`, a window of `BRIEF_SOURCES_PER_BOX` each, merged newest-first and capped at `BRIEF_RECENT_SOURCES_LIMIT` with budget priority over the box list; the box list keeps only boxes that hold sources, in compact rows. Both leave out the same sources.
5. **Brief falls back to sources.** `brief` adds `recentSources` (the newest `BRIEF_SOURCES_PER_BOX` titles and dates per visible box, from SQL with a window function, never loading the brain), `boxes` (counts per visible box) and one `enrichment` line. Titles and dates only, inside the role's sensitivity, budgeted like the other sections.
6. **An owner's `all` needs the passkey once.** The owner's first answer `all`, or a move from `selected` to `all`, returns an approval link ([ADR 0009](0009-per-connection-box-selection-and-passkey-approval-for-restricted-boxes.md)); once approved, the connection stays `all`. The option text for the owner reads "every box, including restricted (asks for your passkey once)"; for every other role "every non-restricted box this role allows". `connection_setup` returns the text for the caller's role as `allBoxesOption`.

## Alternatives considered

| Option | Pros | Cons | Why not |
| ------ | ---- | ---- | ------- |
| Newest-first queue | The latest imports are enriched first | Reverses the existing contract; the owner's import order is arbitrary | Relevance comes from the read hints, which name what the AI is reading |
| Offset cursor on `pending_enrichment` | Stable pages while items are submitted | Items submitted shift the offsets; the extra state adds a failure mode | The queue drains by submission, so a head-of-queue page is already the next page |
| Enrich on the server with an LLM at import | Facts without an AI in the loop | Cost and a server-side model in the privacy path; the owner chose the client AI | Rejected by the owner's decision |
| Hint in every result line | Simpler | Unbounded output on a wide search | Bounded by a constant |
| Keep the owner's `all` without a passkey | No change to the approval flow | The text promised a restricted-box answer with no gate | The owner asked for the passkey once |

## Consequences

- Deploying the migration re-queues the owner's existing imports; the queue then holds thousands of rows. `pending_enrichment` and the brief count stay bounded by `limit` and by the index.
- Client AIs read hints on every search and read, so they submit facts for what they already read. Each submission is a write, audited as before.
- An owner connection that has never answered the box question still reaches every box, as ADR 0009 states; the passkey applies to the answer `all`, not to an unanswered connection. This is unchanged and listed under Revisit when.
- The migration is append-only; no existing migration changes.

## Evidence

- `apps/server/test/enrichment-queue.test.ts`: an import without facts stays pending, an import with facts is done; hints are bounded and absent for a restricted box the connection cannot reach; brief shows sources and counts with no facts and never restricted titles to a limited connection.
- `libs/core/test/enrichment-backfill-migration.test.ts`: the backfill queues an imported source without facts, leaves remembered sources and sources with facts done.
- `apps/server/test/owner-selection.test.ts`: the owner's first `all` needs the passkey; `connection_setup` names the owner option and the other roles' option.

## Revisit when

- The queue grows past what a paged pending read serves in one call without a cursor.
- An unanswered owner connection must be limited by default; it reaches restricted boxes today, as ADR 0009 describes.
- Client AIs stop submitting hinted sources; then the hint text or the bound changes.
