# Test plan: Scopes and relationships

Written after the build. Each box names the test file that covers it; the names come from the merged tests.

- [x] Box visibility for each role and grant set, a restricted box hidden from a null-set connection, and the owner seeing restricted boxes. Evidence: `libs/core/test/relationships.test.ts` (`neighbors, between and path see nothing of a restricted box without naming it`), `apps/server/test/connection-boxes.test.ts`.
- [x] Relation kinds: symmetric and directed marks. Evidence: `libs/core/test/relationships.test.ts` (`marks symmetric and directed relations`).
- [x] Writing: a symmetric relation is stored once, a directed one keeps its direction, a repeat is ignored, a self-relation stores nothing. Evidence: `libs/core/test/relationships.test.ts`, `writing relationships`.
- [x] Reading: only accepted relationships after review; validity in time; a timeline of accepted and proposed edges. Evidence: `libs/core/test/relationships.test.ts`, `reading relationships`; `apps/server/test/relationships.test.ts`, `reviewing and reading relationships`.
- [x] Path: the shortest chain inside one box, each hop stated. Evidence: `apps/server/test/relationships.test.ts` (`path finds the shortest chain`).
- [x] A box the connection cannot see answers exactly like a missing box; an entity of another box is not found by name and no edge joins two boxes. Evidence: `apps/server/test/relationships.test.ts`, `relationships respect boxes`.
- [x] Intake: an endpoint that resolves to nobody is dropped and the call succeeds; a relation outside the closed set stores nothing. Evidence: `apps/server/test/relationships.test.ts`, `proposing relationships through remember`.
- [x] Identity across boxes: the link shows only to a reader that sees both boxes; linking twice stays one link; merging keeps the link. Evidence: `apps/server/test/relationships.test.ts`, `identity across boxes`; `libs/core/test/relationships.test.ts`, `identity across boxes`.
- [x] Erasure: forgetting a source deletes the relationships it proposed. Evidence: `libs/core/test/relationships.test.ts` (`erasure`).
- [x] Migration: the box rebuild keeps rows. Evidence: `libs/core/test/boxes-migration.test.ts`, `apps/server/test/adapters/brain-schema.test.ts`.
- [ ] Revocation: a revoked connection cannot read boxes it had. Not checked in this pass: no test in the two relationship files asserts it; `apps/server/test/connection-boxes.test.ts` is the place to confirm it.

Run on this branch: `libs/core/test/relationships.test.ts` and `apps/server/test/relationships.test.ts` are green (part of 44 and 29 tests).
