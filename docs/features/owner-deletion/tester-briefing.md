# Tester briefing: Owner deletion

## What changed

An operator route and script delete a suspended owner's data: containers, brain, R2 prefix, KV keys, directory rows, then the owner row, with an audit row per run.

## How to run

`pnpm --filter @akasha/server test`, then the owner-deletion files alone with `pnpm --filter @akasha/server exec vitest run test/owner-deletion.test.ts test/operator-route.test.ts test/delete-owner-command.test.ts`.

## Red today, green after

At `6e7c46a` (tests only) the three test files fail at load, because the modules they import do not exist yet. At `e0ea2d4` they pass.

## Hypotheses to attack

- The route can be reached without the token or with a token of another length.
- A confirmation of a different owner's name deletes anything.
- A run on an owner that is not suspended removes data.
- A second owner's data is touched.

## Known gaps

- No automated test of a live container instance.
- Eventual consistency of R2 and KV listings is not modelled.
