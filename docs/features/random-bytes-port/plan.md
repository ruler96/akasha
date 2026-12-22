# Plan

- [x] Add `bytes` to the core Random port and remove `systemRandom` from core.
- [x] Add `apps/server/src/random-adapter.ts` and its contract test.
- [x] Put `random` in `brainDependenciesOf`; `BrainStore` already reads it from the bundle.
- [x] Thread `random` through `serveRequest`, `openBrain`, `ConnectionCapability`, `createApproval`, `generateApprovalId`, `generateInviteToken` and `pageResponse`.
- [x] Move test and script usages to `test/system-random.ts`.
- [x] Remove the ratchet entries that no longer match a violation and lower the constant to match.
- [ ] Operator route: the `crypto.subtle.timingSafeEqual` cast is replaced by a constant-time digest comparison in `src/operator-route.ts` rather than a Workers-only adapter. A port would have needed a new adapter that the processor rule only lets the composition roots import, and the comparison is over fixed-length digests. Team lead to confirm.

| Step | What breaks | Signal | Back out |
| --- | --- | --- | --- |
| A handler is called without `random` | Compile error | `tsc` in `apps/server` | Pass `random` |
| A fake Random lacks `bytes` | Compile error | `tsc` in `libs/core` and `apps/server` | Add `bytes` to the fake |
| The bundle drops `random` | Compile error in `BrainStore` reads | `tsc` in `apps/server` | Restore the bundle member |
