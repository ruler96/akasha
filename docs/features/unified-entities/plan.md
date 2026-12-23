# Unified entities: plan

Decision: [ADR 0041](../../adr/0041-one-person-across-boxes.md). Spec: [spec.md](spec.md). Tests: [test-plan.md](test-plan.md).

This PR is docs only. No code moves until the owner approves the plan. Merge, move and forget code (`merge_entities`, `move_sources`, `forget`) is not touched before PR 5, because other tracks are working in those areas.

## Split into small PRs

This PR is docs only. No code moves until the owner approves the plan. Merge, move and forget code (`merge_entities`, `move_sources`, `forget`) is not touched before PR 5, because other tracks are working in those areas.

**Dependency.** PR 2 changes the `edges` key and the edge reads, so it comes after track-x's relationships auto-accept PR (branch `feat/relationship-auto-accept`), which also touches edges. PR 2 merges main after that PR lands, not in parallel with it.

Each PR keeps the app working on its own. The schema change lands with its migration, and every read keeps its current filter until its PR switches it.

1. **Docs (this PR).** ADR 0041, feature docs, index rows, and a status line on ADR 0008.
2. **Schema and migration.** New tables `entity_names`, `entity_redirects`, `entity_merge_candidates`, `merged_edge_archive`; `entity_aliases` key; `edges` key; `AUTOINCREMENT` on `entities`. The migration (spec, Migration steps 1 to 8) runs in the storage migration list, including identity merges, exact full name merges and the review list. Store tests on a seeded two-box database, run twice, and an unmerge round trip. Nothing reads the new tables yet, so behaviour is unchanged.
3. **Reads.** Candidate lookup, visible entities, display name, edge and commitment names, `path`, `identity_of`, redirect resolution switch to name rows. Each read keeps the box predicate. Store tests and an end-to-end test with two connections.
4. **Writes.** Attach-through-visible-names rule for `remember` and the entity scope check. Store and server tests for a write whose only match is in a hidden box.
4b. **Kind from the relation.** `EntityRequest` gets a required `kind`; the target of `works_at`, `client_of`, `founded` and `member_of` is an organization, and a disagreement becomes a divergence (spec, Kind). Red store test first: a `works_at` write to a new organization stores `company`. Own PR, after PR 2, because it touches the write path that PR 2 changes.
5. **Merge, move and forget.** `merge_entities` across boxes (owner only), `move_sources` moving name rows, `forget` removing name rows and orphan persons. Replaces `identity_links` in `link_identity`. Store and server tests for each.
6. **Owner review, unmerge and counts.** Owner tools to list and approve `entity_merge_candidates` (one by one, by person, by kind), the merged-automatically list, `unmerge`, the count in `brief` and `status` (owner only), removal of `identity_links` reads, and the two-connection end-to-end suite (test plan, end-to-end section).

## Files by area

| Area | Files |
| ---- | ----- |
| Schema and migration | `libs/core/src/boxes-schema.ts`, the storage migration list, `libs/core/test/boxes-migration.test.ts` |
| Read statements | `libs/store-sqlite/src/graph-read-statements.ts`, `role-statements.ts`, `box-scope-sql.ts`, `sql-graph-read-model.ts`, `libs/core/src/graph-read-model.ts` |
| Entity port | `libs/core/src/entity-repository.ts`, `libs/store-sqlite/src/entity-repository.ts`, `libs/core/src/memory-entity-repository.ts` |
| Writes | `libs/store-sqlite/src/graph-statements.ts` (`createEntityStatements`, `intakeStatements`), `libs/core/src/graph-writes.ts` |
| Merge, move, forget | `libs/store-sqlite/src/source-move-repository.ts`, `graph-statements.ts` (`mergeEntitiesStatements`, `forgetSourceStatements`), `apps/server/src/owner-tools.ts`, `owner-data-tools.ts` |
| Identity | `apps/server/src/relationship-tools.ts`, `owner-relationship-tools.ts` |

File names are from the current tree and are checked again in each PR.

## Order inside PR 2

1. Create the new tables and copy aside the old ones (ADR 0008 pattern).
2. Automatic merges from `identity_links`, with redirects.
3. Name rows from the old entities.
4. Candidate list.
5. Repoint, then self-loop cleanup logged to audit.
6. Drop the old tables, rebuild the search index.

## Uniqueness check

PR 2's migration groups and checks by normalized name, not by the stored `canonical_name`. Its red test is listed in the test plan: a case variant in one box is one group on the review list.

## Rollback

PR 2 runs in one transaction. If any step fails the database is unchanged. After PR 2 each automatic merge is reversible with `unmerge` (PR 6), and every removed id maps to its survivor, so a merge can be undone even before PR 6 by rebuilding from the backup tables until they are dropped in PR 6.

## Open questions for the owner

Resolved on 2026-12-23: display name is the most-mentioned visible box, ties to the oldest; alias-only matches stay on the review list; candidates can be approved in batches (by person, or all of one kind) as well as one by one; automatic exact full name merges are marked and reversible; the merged-automatically count shows in `brief` and `status` for the owner.

