# Test plan: bounded vector scan and degrade

- [ ] Embedder throws: search answers with the lexical sources, `vectorLeg` is `unavailable` (`search-sources.test.ts`)
- [ ] Embedder never answers, budget 10 ms: search answers lexically, `unavailable`
- [ ] Embedder answers in time: `vectorLeg` is `available`
- [ ] 4,097 chunks: no page read is larger than `VECTOR_SCAN_PAGE_ROWS`
- [ ] Hidden box chunks spanning several pages are never ranked (isolation)
- [ ] 50,000 and 100,000 chunks: peak live memory under 64 MiB, p50 printed (`source-vectors-scale.test.ts`)
- [ ] Existing isolation tests (`never ranks a source whose box the scope cannot see`, forget) still pass
