# Test plan

- [x] The adapter returns the requested number of bytes (`apps/server/test/random-adapter.contract.test.ts`).
- [x] Two calls to the adapter return different bytes (same file).
- [x] Invite, OAuth, owner tools, refresh reuse, media extraction, media preparation, restore roundtrip, edge runner and source intake tests pass with the test helper (`apps/server`, 241 tests).
- [x] Core edge retry tests pass with the Random fake that has `bytes` (`libs/core/src/edge-retry.test.ts`).
- [x] The architecture ratchet matches the allow-list (116).
