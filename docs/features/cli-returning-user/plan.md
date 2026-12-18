# Plan: CLI for a returning user

Disjoint paths per step. Steps are ticked by the developer when done.

## Steps

- [ ] 1. Session: heartbeat in `tools/cli/src/session-lock.ts`; refusal mapping in `session.ts`, `oauth-client.ts`, `auth-constants.ts`.
- [ ] 2. Help: `tools/cli/src/usage.ts`, `constants.ts`, `main.ts`.
- [ ] 3. Verify backoff: `libs/core/src/constants.ts`, `verification-statements.ts`, `apps/server/src/owner-verification-tools.ts`, `tools/cli/src/verify-command.ts`, `retry-fetcher.ts`.
- [ ] 4. Paths: `tools/cli/src/reference-display.ts`, `import-command.ts`, `move-command.ts`, `main.ts`, `docs/connect-your-ai.md`.
- [ ] 5. Aliases: blocked on the owner's answer (see spec).
- [ ] 6. Awaiting attachment: `libs/core/src/media-job-statements.ts`, `apps/server/src/owner-media-tools.ts`, `tools/cli/src/extraction-command.ts`, `import-plan.ts`.

## Failure modes

| Step | What breaks | Concrete signal | How to back out |
| ---- | ----------- | --------------- | --------------- |
| 1 | heartbeat keeps a dead lock alive forever | a lock older than the stale window survives a crashed process | revert the heartbeat commit; the stale takeover returns |
| 3 | batch check refuses a page that fits | verify stops with the rate-limit message at a count below 40 | revert to the per-run count check |
| 4 | a real path still prints | a test that greps the report for `/Users/` fails | revert the display commit |
| 6 | pointer detection misses a source | `awaitingAttachment` empty after a pointer import | revert the statement; the count returns to absent |
