# Plan: Source reading and grouped search

**Spec:** spec.md
**Tier:** 🟡
**Seam:** `libs/core` queries and the read tools of `apps/server`.

## Steps

- [ ] Core: enums, constants, grouped `searchStatement`, `searchSources`, `readSourcePage`, title index at intake and restore, backfill migration.
- [ ] Server: `read_source`, grouped `search`, `Source not found`.
- [ ] Protocol text, `docs/connect-your-ai.md` block and tool table, recall skill.
- [ ] CLI: 120 s for `import_sources`, `restore_records` and `export_records`.

## Failure modes

| Step | What breaks | Signal | Back out |
| ---- | ----------- | ------ | -------- |
| Migration | a brain wakes with the title rows missing or doubled | `title-index-migration.test.ts` red | revert the last entry of `SCHEMA_MIGRATIONS` before deploy |
| Search SQL | a window function unsupported by the Durable Object SQLite | `source-tools.test.ts` red in workerd | fall back to grouping in code |
