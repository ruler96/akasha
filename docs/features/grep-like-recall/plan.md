# Plan: Grep-like recall

**Spec:** spec.md
**Tier:** 🟡
**Seam:** `libs/core` search and `apps/server` read tools.

## Steps

- [x] Red tests: core search, compact formatter, protocol rules, server search.
- [x] Core: `SearchOrder`, `SearchFormat`, date and superseded columns, `searchQueries`, `formatCompactSearch`, `isSuperseded` on the source page.
- [x] Server: `search` inputs, compact answer, compact JSON envelope, shorter descriptions and date schema, `status` without empty boxes.
- [x] Protocol text, `docs/connect-your-ai.md` block, recall skill, benchmark next steps.

## Failure modes

| Step | What breaks | Signal | Back out |
| ---- | ----------- | ------ | -------- |
| Search SQL | the extra joins change which sources a scope sees | `search-sources.test.ts` scope matrix red | revert the SQL columns |
| Date schema | an invalid calendar date accepted | `write-tools.test.ts` red | restore `z.iso.date()` |
