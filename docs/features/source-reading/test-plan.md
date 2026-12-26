# Test plan: Source reading and grouped search

- [ ] `libs/core/test/search-sources.test.ts`: grouping with positions and dates, title hit, strict strategy, fallback with prefixes, short terms not expanded, caps, kind filter, restricted box never in snippets, titles or box slugs.
- [ ] `libs/core/test/title-index-migration.test.ts`: titles of existing sources backfilled in their own scope.
- [ ] `libs/core/test/read-source.test.ts`: scope matrix (role, restricted, selection, archived, unknown id), paging to a null `nextOffset`, window past the end, media list.
- [ ] `apps/server/test/source-tools.test.ts`: untrusted wrapping, paging, bound, same answer for hidden and unknown, another owner's id, audit by count, position read back through `read_source`.
- [ ] `apps/server/test/restore-roundtrip.test.ts`: title rows survive a restore.
- [ ] `libs/core/src/memory-protocol.test.ts` and `tools/docs-check/src/client-harness.test.ts`: protocol rules and the docs block.
- [ ] `tools/cli/src/request-timeout.test.ts`: 120 s for the batch tools, 20 s for the rest.
