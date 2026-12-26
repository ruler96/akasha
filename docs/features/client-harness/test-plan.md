# Test plan: Client harness

Written after the first build. Each box names the test that covers it.

- [x] The protocol constant equals what the initialize instructions, the resource and the docs block show. Evidence: `libs/core/src/memory-protocol.test.ts`.
- [x] Client harness rules and the docs block equal the constant. Evidence: `tools/docs-check/src/client-harness.test.ts`.
- [x] Server surface: prompts, resources, `status` and `brief` tools. Evidence: `apps/server/test/harness.test.ts`.
- [ ] Plugin: the `SessionStart` hook prints an instruction and makes no network call. Not checked by a test in this pass; the hook is a two-line shell script (`plugins/claude-code/hooks/session-start.sh`).
- [ ] Phases 4 to 6: not built, nothing to test.

Run on this branch: `libs/core` 3 files (includes `memory-protocol.test.ts` and `client-harness.test.ts`) and `apps/server/test/harness.test.ts` are green (part of 44 and 29 tests).
