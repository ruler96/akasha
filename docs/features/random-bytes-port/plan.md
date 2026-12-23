# Plan

- [x] Add `bytes` to the core Random port and remove `systemRandom` from core.
- [x] Add `apps/server/src/adapters/random-adapter.ts` and its contract test.
- [x] Put `random` in `brainDependenciesOf`; `BrainStore` already reads it from the bundle.
- [x] Thread `random` through `serveRequest`, `openBrain`, `ConnectionCapability`, `createApproval`, `generateApprovalId`, `generateInviteToken` and `pageResponse`.
- [x] Move test and script usages to `test/system-random.ts`.
- [x] Remove the ratchet entries that no longer match a violation and lower the constant to match.
- [x] Operator route compares digests through the `TimingSafeComparer` port; `systemTimingSafeComparer` (`apps/server/src/adapters/timing-safe-comparer-adapter.ts`) wraps `crypto.subtle.timingSafeEqual`, threaded through `serveRequest` like random.

| Step | What breaks | Signal | Back out |
| --- | --- | --- | --- |
| A handler is called without `random` | Compile error | `tsc` in `apps/server` | Pass `random` |
| A fake Random lacks `bytes` | Compile error | `tsc` in `libs/core` and `apps/server` | Add `bytes` to the fake |
| The bundle drops `random` | Compile error in `BrainStore` reads | `tsc` in `apps/server` | Restore the bundle member |
