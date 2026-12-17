# Test plan: Grep-like recall

- [ ] `libs/core/test/search-sources.test.ts`: newest, oldest, relevance; ingested date only without original date; limit keeps the newest; superseded source and fact; merge with `matchedQueries`; line seen by two queries listed once; strictness of the merged strategy; every line up to the lines per source; restricted and archived boxes hidden in every order and with several queries.
- [ ] `libs/core/src/search-compact.test.ts`: line shape, kind for hits without position, superseded marks, queries shown only when several, footer, bound with the not-shown count, empty result.
- [ ] `libs/core/src/memory-protocol.test.ts` and `libs/core/test/client-harness.test.ts`: the new rules and the docs block.
- [ ] `apps/server/test/grep-like-search.test.ts`: compact inside the untrusted tag, structured by default, size, `queries` plus `terms`, order, date and superseded on every line, `read_source` flag, scope matrix (restricted, archived, another owner) in compact, structured, newest and oldest, byte budgets of `tools/list` and `status`.
- [ ] `pnpm verify all` and `pnpm e2e`.
