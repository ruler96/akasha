# Plan: Scopes and relationships

**Spec:** spec.md
**Tier:** 🔴
**Seam:** the Durable Object SQLite schema (`apps/server/src/adapters/brain-schema.ts`, `libs/core/src/graph-schema.ts`) and the policy that every read tool applies (`libs/core/src/policy.ts`).
**Written after the build:** this plan was written from the merged commits and the spec, so its steps are the record of what was built, not a plan that was followed step by step.

**Assumptions (decided in the spec, owner approved 2026-12-17):**

- One Durable Object per owner stays. Boxes are rows inside it, not separate stores.
- Visibility is one SQL predicate read on every call, so restricting a box applies to tokens already issued.
- The relation set is closed; the client classifies and the server validates.

## File map

| Group | Paths owned | Built in |
| ----- | ----------- | -------- |
| G1 | `libs/core/src/graph-schema.ts`, `apps/server/src/adapters/brain-schema.ts` (rebuild migrations, `boxes`, `box_id` on every row table, `edges`) | `4fcb5e1`, merge `a6a41b6` |
| G2 | `libs/core/src/policy.ts`, `libs/core/src/graph-queries.ts` (scope clause with box set, undirected path walk, neighbours) | merge `a6a41b6` |
| G3 | `libs/core/src/graph-writes.ts`, `libs/core/src/intake-floor.ts`, `apps/server/src/write-tools.ts` (box required on `remember`, box rule before dedup) | merge `a6a41b6` |
| G4 | `apps/server/src/read-tools.ts`, `apps/server/src/owner-data-tools.ts`, `apps/server/src/owner-tools.ts` (`list_boxes`, `neighbors`, `path`, `relationship_timeline`, `identity_of`, `review_relationship`, `link_identity`, `create_box`, `archive_box`, `set_box_restriction`) | merge `a6a41b6` |
| G5 | Grants with a box set, per connection (`apps/server/src/`, ADR 0009) | `e2994dd` |

## Sequencing

G1 first, because every other group reads the new `box_id`. G2 and G3 ran after it and touch different files. G4 needs G2. G5 came last and was split into its own commit because it changes the grant that every token carries.

## Steps (as built)

- [x] **Step 1 (G1):** a fixture database in the pre-change shape is migrated; row counts and sums are compared before and after.
- [x] **Step 2 (G1):** one default box per (domain, sensitivity) pair; `box_id` backfilled by join; `edges` verified empty before its old shape is dropped.
- [x] **Step 3 (G2):** visibility predicate for each role and for a box set; a restricted box is invisible to a connection with a null set.
- [x] **Step 4 (G3):** `remember` requires a box; an unknown box is a tool error and nothing is stored; a floor raise is rejected and names the fitting box.
- [x] **Step 5 (G4):** read tools return nothing for an invisible box, the same answer as a missing one.
- [x] **Step 6 (G5):** a connection with a box set cannot read another box of the same owner.

## Failure modes

| Step | What breaks | How I notice (the concrete signal) | How I back out |
| ---- | ----------- | ---------------------------------- | -------------- |
| 1 | Rows lost or re-keyed in the rebuild | Counts or sums differ on the fixture | Restore the copied table; the old shape is kept until the check passes |
| 3 | A row visible to the wrong box set | Visibility test for a null or narrowed set returns the row | Revert the predicate; the policy has no per-token copy to clean up |
| 4 | A raised item silently moved to another box | The write succeeds in a box other than the one named | Reject the write with the fitting box named (spec, failure handling) |

**Steps with no backout:** none. The rebuild keeps the old tables until the check passes.
