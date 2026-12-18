# 0023. Owner deletion is an operator action on a suspended owner: ordered, idempotent steps behind an operator token

- Status: Accepted
- Date: 2026-12-18
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [ADR 0004](0004-one-durable-object-sqlite-database-per-owner.md), [ADR 0010](0010-import-provenance-and-media-in-r2.md), [ADR 0018](0018-server-prepares-media-in-a-container.md), [ADR 0005](0005-invite-only-sign-up-with-passkeys-and-no-email.md)

## Context

The only lifecycle operation an owner had was suspension: `suspended_at` refuses every token and every sign-in, and the data stays. Three throwaway smoke owners are suspended in production with their data still stored, and there is no way to remove an owner's data short of a hand-written sequence across six stores. The stores are:

- the brain, one Durable Object SQLite database per owner ([ADR 0004](0004-one-durable-object-sqlite-database-per-owner.md));
- the media originals and staged uploads in R2 under `owners/<ownerId>/` ([ADR 0010](0010-import-provenance-and-media-in-r2.md));
- one media preparation container instance per owner and original ([ADR 0018](0018-server-prepares-media-in-a-container.md));
- the OAuth grants and tokens in KV, keyed `grant:<ownerId>:<grantId>` and `token:<ownerId>:<grantId>:<tokenId>`;
- the directory in D1: the owner row, passkeys, invites, connection boxes, box approvals, spent refresh tokens and WebAuthn challenges.

Wrangler's CLI reaches D1, KV and R2, but it cannot reach a Durable Object's storage or a container instance. Only code running in the Worker can erase the brain, so the deletion has to run there.

## Decision

- **Only a suspended owner can be deleted.** The check is in the directory on every call. A refusal is `owner_not_found` (404), `owner_not_suspended` (409) or `confirmation_mismatch` (400, the confirmation is the owner's display name, compared exactly).
- **One operator route, behind a token.** `POST /operator/owner-deletion` takes `{ ownerId, mode, confirmation }` with `mode` `plan` (counts only) or `delete`. It compares the bearer token with the `OPERATOR_TOKEN` secret through a timing-safe comparison of their SHA-256 digests. Without the secret the route answers 404 to everything, so a deployment that has not set it exposes nothing.
- **Ordered steps, the owner row last.** (1) destroy the preparation containers of the owner's originals, named from the brain's media list; (2) erase the brain; (3) delete every R2 object under `owners/<ownerId>/`; (4) delete the owner's directory rows except the owner row; (5) delete the owner's OAuth keys; (6) delete the owner row, only while it is still suspended. A run that stops at any step leaves the owner row in place, so the same request can be sent again and the steps already done count as zero.
- **Each step is idempotent.** Container destroy of a stopped instance is a no-op; the brain erase on an empty database is a no-op; R2 and KV deletes of missing keys are no-ops; the directory deletes match zero rows. The brain re-applies its schema after the erase, so a later call on the same instance still works and holds no owner data.
- **Audited in the directory.** Every run writes a row to `owner_deletions` with the counts it found, before the first step, and sets `finished_at` after the last. An interrupted run leaves a row with no `finished_at`. The audit holds the owner id and counts only, never memory content or tokens.
- **Operator script.** `pnpm --filter @akasha/server delete:owner -- --owner <ownerId> --confirm "<display name>" [--dry-run] [--remote]`. The script reads the token from `AKASHA_OPERATOR_TOKEN` and calls the origin in `wrangler.toml`; it never reads the token from a file in the repository.

## Alternatives considered

| Option                                                          | Pros                                                 | Cons                                                                                      | Why not                                                                    |
| --------------------------------------------------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Wrangler and REST only, no Worker code                          | No new route                                         | Cannot reach a Durable Object's storage or a container instance                           | Half the data would stay                                                   |
| A Queue or cron that reads a deletion row written by the script | No public route                                      | Adds a trigger, a consumer and a cron config; the count still has to come from the Worker | More moving parts for the same trust level                                 |
| Delete the owner row first, then the rest                       | Stops sign-in at once, which suspension already does | An interrupted run loses the handle that makes the rest resumable                         | Resumability is the requirement                                            |
| Delete the brain before reading its media list                  | Simpler order                                        | A resumed run cannot find the containers to destroy                                       | The media list is read first and containers are destroyed before the erase |
| Soft-delete with a retention window                             | Undo                                                 | Keeps the intimate data the owner asked to remove                                         | Not asked for; a later decision if wanted                                  |

## Consequences

- A new public route exists, guarded only by `OPERATOR_TOKEN`. Its blast radius is every suspended owner's data, so the change is 🔴 and the security review and the human checklist in the pull request apply.
- The `OPERATOR_TOKEN` secret is set with `wrangler secret put` by the owner; it is not in `wrangler.toml`.
- The in-memory vector cache of the brain is cleared on the erase; a Durable Object instance that was already evicted is rebuilt from empty storage.
- A refresh made by the OAuth library during the run could recreate a grant key after the KV step. Such a key is inert: every MCP and media call needs the owner row, which is gone by then, and the key expires on its own TTL. The runbook lists the owner's OAuth keys after the run and reports any left.
- The deletion does not reach backups that Cloudflare keeps for Durable Object storage, R2 and D1 under their own retention, nor multipart uploads that were started and never completed, which R2 does not list. The runbook says so to the owner before the run.
- A write admitted before suspension can land after the brain erase. The run checks the brain again before the owner row goes and fails if a source is there, but a write that lands between that check and the owner row delete is not caught; the runbook asks for a five-minute wait after suspending to make that window practically empty. A retired flag on every brain write path would close it; that is the next step if the window matters.
- If the process stops after the owner row is deleted and before the audit row is finished, the owner is gone and the audit row keeps no `finished_at`; every other store was already emptied at that point.

## Evidence

- `apps/server/test/owner-deletion.test.ts` covers every store and proves a second owner's data is untouched; `apps/server/test/operator-route.test.ts` covers the route's refusals; `apps/server/test/delete-owner-command.test.ts` covers the arguments.

## Revisit when

- An owner needs a retention window or an undo.
- Cloudflare offers an API to erase a Durable Object's storage or a container instance from outside the Worker, which would make the route unnecessary.
