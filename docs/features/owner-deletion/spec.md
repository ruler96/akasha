# Owner deletion

**Status:** In review
**Tier:** 🔴 structural (owner isolation, storage, operator route). Decision: [ADR 0023](../../adr/0023-owner-deletion-is-an-operator-action-on-a-suspended-owner.md).

## Problem

Suspension refuses an owner's tokens and sign-in, but every byte stays stored. Three smoke owners are suspended in production with their data still there, and no operation removes an owner's data across the brain, R2, containers, KV and D1.

## Goals

- Remove everything an owner has, in a safe order, from one operator action.
- Refuse unless the owner is suspended, and refuse a wrong confirmation.
- Idempotent and resumable: an interrupted run is finished by running it again.
- A dry run that lists the counts first, from the same code path as the delete.
- Audit each run in the directory.
- Prove that a second owner's data is untouched.

## Non-goals

- Undo, retention windows or soft delete.
- Deleting data held by Cloudflare backups.
- A UI; the operator script is the only trigger.

## Design

### Data flow

`scripts/delete-owner.ts` → `POST /operator/owner-deletion` (bearer `OPERATOR_TOKEN`) → `handleOwnerDeletionOperator` → `planOwnerDeletion` or `deleteOwner` (`src/owner-deletion.ts`) → stores (`src/adapters/owner-deletion-stores.ts`): containers, brain `deleteAll`, R2 prefix, D1 rows, KV prefixes, owner row last, audit row before and after.

### Interfaces

- Route: `POST /operator/owner-deletion`, body `{ ownerId: uuid, mode: "plan" | "delete", confirmation: string }`. Answers 200 `{ ownerId, mode, counts }`; refusals `{ error }` with 404, 409 or 400. 404 for everything when `OPERATOR_TOKEN` is not set.
- Script: `pnpm --filter @akasha/server delete:owner -- --owner <ownerId> --confirm "<display name>" [--dry-run] [--remote]`.
- Migration `0003_owner_deletions.sql`: the audit table.

### Failure handling

- A step that throws stops the run; the owner row remains, so a rerun resumes.
- Container destroy is best effort per instance and idempotent; a container not running is a no-op.
- A refresh that recreates a KV key during the run is inert (every call needs the owner row) and expires on its TTL; the runbook lists the owner's keys after the run.

## Open questions → answers

- Route or queue? Route: the brain and containers are reachable only from the Worker. See ADR 0023.
- Soft delete? No; the owner asked for removal.

## Test strategy summary

Store-level tests for each store, orchestrator tests for refusals, counts, idempotency, resume and audit, a second-owner isolation test, route tests for auth and refusals, and argument tests for the script. See `test-plan.md`.
