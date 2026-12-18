# Test plan: hybrid enrichment

Each box is one test. Evidence is the test name and the commit.

- [ ] An import without facts leaves its queue row pending; `pending_enrichment` lists it (`enrichment-queue.test.ts`)
- [ ] An import with facts completes its queue row (`enrichment-queue.test.ts`)
- [ ] `search` returns at most `ENRICHMENT_HINT_MAX_COUNT` hints for queued sources (`enrichment-queue.test.ts`)
- [ ] `read_source` for a queued source returns a hint; `read_sources` for a source outside the scope returns `Source not found` and no hint (`enrichment-queue.test.ts`)
- [ ] A restricted box is hidden from a connection that cannot reach it, with no hint and no id in the result (`enrichment-queue.test.ts`)
- [ ] `brief` with zero facts lists recent sources per box, counts and one enrichment line (`enrichment-queue.test.ts`)
- [ ] `brief` never lists titles of a restricted box to a limited connection (`enrichment-queue.test.ts`)
- [ ] The backfill queues an imported source without facts and leaves remembered and fact-carrying sources done (`enrichment-backfill-migration.test.ts`)
- [ ] An owner's first `all` returns an approval; after approval the connection is `all` (`owner-selection.test.ts`)
- [ ] `connection_setup` names the owner option for the owner and the other option for other roles (`owner-selection.test.ts`)
- [ ] The protocol block in `docs/connect-your-ai.md` equals `MEMORY_PROTOCOL` (`client-harness.test.ts`)
