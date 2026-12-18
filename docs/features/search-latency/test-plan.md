# Test plan: search latency and rate limit

- [ ] A repeated search reads no stored vectors (`search-sources.test.ts`)
- [ ] A chunk backfilled after the cache was filled is ranked (existing backfill test, with the cache)
- [ ] A forgotten source is never returned from a cache filled before the forget, when the next chunk reuses its row id (`search-sources.test.ts`)
- [ ] Timings are returned to the owner role and withheld from another role (`search-timings.test.ts`)
- [ ] A hidden chunk is never ranked from a cache filled by a wider scope
- [ ] Above the byte budget the scan reads the stored vectors on each search
- [ ] Timings report lexical and vector milliseconds
- [ ] The 61st search in the window is refused with a retry time (`search-rate-limit.test.ts`)
- [ ] 18,800 chunks: warm p50 under 500 ms; 50,000 and 100,000 chunks under the memory budget (`source-vectors-scale.test.ts`)
