# Plan

- [x] Make `fetcher` required in `fetchOpenRouterModels`, `fetchAccountUsage` and `runOpenRouter`.
- [x] Add `systemFetcher()` in `tools/benchmark/src/adapters/node-adapters.ts` and pass it from the two entry points.
- [x] Delete the three stale `fetch` ratchet entries and lower the constant from 129 to 126.

| Step | What breaks | Signal | Back out |
| --- | --- | --- | --- |
| A caller omits `fetcher` | Compile error | `tsc` in `tools/benchmark` | Pass `fetcher` |
| A new bare `fetch` in an entry file | Architecture violation | `tools/architecture` tests | Route it through `systemFetcher()` |
