# Test plan

- [x] The adapter returns the requested number of bytes (`apps/server/test/adapters/random-adapter.contract.test.ts`).
- [x] Two calls to the adapter return different bytes (same file).
- [x] The server suite passes (`apps/server`, 865 tests), covering invites, OAuth, owner tools, refresh reuse, media extraction, media preparation, restore roundtrip, connection approval and isolation.
- [x] Core tests pass with the Random fake that has `bytes` (`libs/core`, 595 tests).
- [x] The architecture gate passes and the ratchet matches the allow-list (`tools/architecture`, 154 tests).
- [x] The system timing-safe comparer equates equal texts, rejects one-character differences and different lengths (`apps/server/test/adapters/timing-safe-comparer-adapter.contract.test.ts`).
- [x] Operator route tests pass with the comparer threaded (`apps/server/test/operator-route.test.ts`).
