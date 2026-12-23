# Plan: hybrid enrichment

Steps are checked off by the developer who builds them.

- [x] Red tests for the import queue, the read hints, the brief fallback and the owner box question
- [x] Import passes its classification only when it carries content (`apps/server/src/owner-import-tools.ts`)
- [x] Backfill migration appended to `SCHEMA_MIGRATIONS` (`libs/core/src/enrichment-backfill-schema.ts`)
- [x] Scoped queued-sources and recent-sources statements (`libs/core/src/role-queries.ts`)
- [x] Hint helper and wiring in search, read_source and read_sources (`apps/server/src/enrichment-hints.ts`, `apps/server/src/read-tools.ts`)
- [x] Brief fallback (`apps/server/src/harness-tools.ts`)
- [x] Owner `all` needs the passkey; role-aware option text (`apps/server/src/adapters/connection-capability.ts`, `libs/core/src/connection-boxes.ts`)
- [x] Protocol text and docs sync (`libs/core/src/memory-protocol.ts`, `docs/connect-your-ai.md`, `plugins/claude-code/skills/akasha-recall/SKILL.md`)
- [ ] Reviewer and security reviewer findings fixed
- [ ] `bash scripts/verify.sh` and `pnpm docs:check` green

| Step | What breaks | Signal | Back out |
| ---- | ----------- | ------ | -------- |
| Backfill migration | a large number of rows requeued at once | pending count jumps on first wake | the migration is an `UPDATE`; rows can be set back to done |
| Hint query | a scope mistake shows a hint for a restricted source | the restricted-box test fails | drop `enrichmentHints` from the three handlers |
| Owner passkey | an owner answer that stored `all` before now asks again | `owner-selection` test fails | revert `isWidening` |
