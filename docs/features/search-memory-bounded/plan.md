# Plan: bounded vector scan and degrade

- [x] Red tests for degrade and paging (`libs/core/test/search-sources.test.ts`), committed on their own
- [x] Int8 quantize and quantized decode helpers (`libs/core/src/source-chunks.ts`)
- [x] Paged scan replacing the Float32 matrix (`libs/core/src/source-vectors.ts`)
- [x] Degrade with a time budget and `vectorLeg` status (`libs/core/src/hybrid-sources.ts`, `libs/core/src/graph-enums.ts`)
- [x] Server log line and matrix reset removed (`apps/server/src/read-tools.ts`, `apps/server/src/brain-store.ts`)
- [x] Scale test at 50,000 and 100,000 chunks (`libs/core/test/source-vectors-scale.test.ts`)
- [x] ADR 0019 amendment
- [ ] Other whole-brain readers measured (PR body)
- [ ] Reviewer and security-reviewer sub-agents on the final diff
- [ ] `scripts/verify.sh` green, `docs:check` green, CI green on the head

## Failure modes

| Step | What breaks | Signal | Back out |
| ---- | ----------- | ------ | -------- |
| Paged scan | Keyset skips or repeats rows | Scale test ids differ from brute force; isolation test | Revert `source-vectors.ts` |
| Budget | Budget too small, leg always unavailable | `vectorLeg` unavailable in the owner's logs | Raise `VECTOR_LEG_TIME_BUDGET_MS` |
| Scope in page query | Hidden chunk ranked | Multi-page isolation test | Revert; never ship |
