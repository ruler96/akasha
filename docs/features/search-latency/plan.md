# Plan: search latency and rate limit

- [x] Red tests: cache, cache invalidation and isolation, budget fallback, timings, rate limit (`libs/core/test/search-sources.test.ts`, `apps/server/test/search-rate-limit.test.ts`)
- [x] Chunk cache with fingerprint and byte budget (`libs/core/src/source-vectors.ts`)
- [x] Timings on the search outcome (`libs/core/src/hybrid-sources.ts`)
- [x] Search rate limit (`libs/core/src/role-queries.ts`, `apps/server/src/search-rate-limit.ts`, `apps/server/src/read-tools.ts`)
- [x] Owner-sized bench (`libs/core/test/source-vectors-scale.test.ts`)
- [x] ADR 0019 amendment
- [x] Review fixes: row-id reuse after forget (consistency check), shared cold load, per-chunk overhead in the cap, owner-only timings
- [ ] Gates green, reviewers, PR, CI

## Failure modes

| Step | What breaks | Signal | Back out |
| ---- | ----------- | ------ | -------- |
| Cache | Stale ranking after a backfill | Invalidation test | Remove `cache.chunks` use |
| Cache | Hidden chunk ranked from the cache | Isolation test | Revert scoring to scope SQL |
| Rate limit | Owner refused too early | `read_audit` count in server test | Raise `SEARCH_RATE_LIMIT` |
