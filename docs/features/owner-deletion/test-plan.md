# Test plan: Owner deletion

## The failing test first

The test files were committed before the implementation: `apps/server/test/owner-deletion.test.ts`, `operator-route.test.ts`, `delete-owner-command.test.ts`.

## Unit

- [x] Refuses an owner that is not suspended, for delete and for plan; nothing is removed.
- [x] Refuses an unknown owner (`owner_not_found`).
- [x] Refuses a confirmation that is not the display name (`confirmation_mismatch`).
- [x] Plan counts every store and removes nothing.
- [x] Store: brain erase empties the sources and keeps the schema usable.
- [x] Store: preparation destroy names `ownerId:sha256` for each original; no-op without a container binding.
- [x] Store: R2 delete removes only the owner prefix.
- [x] Store: KV delete removes only the owner's grant and token keys.
- [x] Store: directory rows delete without the owner row; owner row delete only while suspended.

## Request level

- [x] No token configured: 404 for every request.
- [x] Wrong bearer token: 401.
- [x] Non-POST with the token: 405.
- [x] Malformed body: 400.
- [x] Plan answers counts and keeps the owner.
- [x] Not suspended: 409; wrong confirmation: 400; nothing removed.
- [x] Delete answers the removed counts; a second request answers 404.

## Isolation

- [x] A second owner keeps its brain sources, R2 objects, KV keys, directory rows and owner row when the first is deleted.

## Idempotency and resume

- [x] A second run after completion is refused as not found.
- [x] A run interrupted after the R2 and KV steps is finished by the next run; the plan shows the remainder.

## Audit

- [x] One `owner_deletions` row per run with the counts and `finished_at`.

## Edge cases found during execution

- The brain instance kept no schema after `deleteAll`; fixed by re-applying the schema in `deleteAll` (found by the store test).
- Test fixture reused one grant id across owners and violated the `connection_boxes` primary key; fixed per owner.

## Coverage honesty

- The brain re-check before the owner row is not exercised by a test: reaching it needs a write that lands after the erase, which the harness does not inject.

- Not covered by automated tests: a real Durable Object container instance (the test binding has none; the destroy path is covered through a fake namespace and a no-container no-op), real R2 and KV eventual consistency, and the production dry run.
