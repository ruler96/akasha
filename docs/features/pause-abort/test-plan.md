# Test plan

- [x] A pause that elapses resolves (`apps/server/test/adapters/pause-adapter.test.ts`).
- [x] An abort during the pause rejects with the abort reason (same file).
- [x] An already aborted signal rejects at once with the abort reason (same file).
- [x] The deadline and verifier tests in `libs/core` and the client tests still pass.
