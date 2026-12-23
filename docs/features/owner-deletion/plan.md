# Plan: Owner deletion

## File map

| Path                                                                  | Change                                                        |
| --------------------------------------------------------------------- | ------------------------------------------------------------- |
| `apps/server/migrations/0003_owner_deletions.sql`                     | audit table                                                   |
| `apps/server/src/adapters/owner-deletion-stores.ts`                            | per-store reads and deletes                                   |
| `apps/server/src/owner-deletion.ts`                                   | refusals, counts, ordered deletion, audit                     |
| `apps/server/src/operator-route.ts`                                   | the operator route                                            |
| `apps/server/src/brain-store.ts`                                      | `deleteAll`, `countSources`, `mediaSha256s`                   |
| `apps/server/src/adapters/media-preparation-container.ts`                      | `destroyInstance`                                             |
| `apps/server/src/brain-routing.ts`                                    | `brainStubOf`, the one place an owner id becomes a brain stub |
| `apps/server/src/media-key.ts`                                        | `ownerObjectsPrefixOf`                                        |
| `apps/server/src/index.ts`, `env.d.ts`, `constants.ts`, `enums.ts`    | route, secret, constants, enums                               |
| `apps/server/scripts/arguments.ts`                                    | argument helpers shared with the invite script                |
| `apps/server/scripts/delete-owner*.ts`, `apps/server/package.json`    | operator script                                               |
| `apps/server/vitest.config.ts`                                        | test operator token                                           |
| `docs/adr/0023-*`, `docs/runbooks/deploy.md`, `apps/server/README.md` | decision, procedure, configuration                            |

## Sequencing

1. Red tests: stores, orchestrator, route, command. Committed before the code.
2. Migration, stores, orchestrator, brain and container methods.
3. Route, script, docs.

## Steps

- [x] Red tests for stores, orchestrator, route and command
- [x] Migration `0003_owner_deletions.sql`
- [x] Store functions and brain/container methods
- [x] Orchestrator with refusals, counts and audit
- [x] Operator route and mount in the Worker
- [x] Script, command module and shared argument helpers
- [x] ADR 0023, runbook section, README

## Failure modes

| Step              | What breaks                         | Signal                                         | Back out                                     |
| ----------------- | ----------------------------------- | ---------------------------------------------- | -------------------------------------------- |
| Container destroy | a container stays up                | the instance keeps running in the dashboard    | the container idles out; a rerun destroys it |
| Brain erase       | storage survives                    | a count after the run is non-zero              | rerun; the erase is idempotent               |
| R2 delete         | objects left                        | a dry run lists stored objects                 | rerun                                        |
| KV delete         | keys left or recreated by a refresh | a dry run lists OAuth keys                     | rerun                                        |
| Owner row         | deleted before the rest             | not possible: last step, guarded by suspension | n/a                                          |

## Z. Prove and ship

- `pnpm --filter @akasha/server test`, `typecheck`, then `bash scripts/verify.sh`.
- Not run against production. The lead runs it on the three smoke owners after review.
