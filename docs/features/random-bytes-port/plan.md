# Plan

- [x] Add `bytes` to the core Random port and remove `systemRandom` from core.
- [x] Add `apps/server/src/random-adapter.ts` and the contract test.
- [x] Thread `randomPort()` through `BrainStore`, `index.ts`, `e2e/worker.ts` and `serveRequest`.
- [x] Move test and script usages to `test/system-random.ts`.
- [x] Delete the four stale ratchet entries and lower the constant from 120 to 116.

| Step | What breaks | Signal | Back out |
| --- | --- | --- | --- |
| A BrainStore subclass forgets `randomPort()` | Compile error | `tsc` in `apps/server` | Add the override |
| A fake Random lacks `bytes` | Compile error | `tsc` in `libs/core` and `apps/server` | Add `bytes` to the fake |
