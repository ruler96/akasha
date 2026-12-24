# Unified entities: plan

Decision: [ADR 0041](../../adr/0041-one-person-across-boxes.md). Spec: [spec.md](spec.md). Tests: [test-plan.md](test-plan.md).

This PR is docs only. No code moves until the owner approves the plan. Merge, move and forget code (`merge_entities`, `move_sources`, `forget`) is not touched before PR 5, because other tracks are working in those areas.

## Split into small PRs

This PR is docs only. No code moves until the owner approves the plan. Merge, move and forget code (`merge_entities`, `move_sources`, `forget`) is not touched before PR 3, because other tracks are working in those areas.

1. **Docs (merged).** ADR 0041, feature docs, index rows, and a status line on ADR 0008.
2. **Safe slice (#321, merged).** The SQL name fold, tested for equality against `normalizeText`, and the four new tables created empty with enum CHECKs. Nothing reads or writes them.
3. **Single cutover (one PR, one deploy).** The data migration, the read switch, the write switch (intake, merge, move, forget) and the drop of the old tables ship together. A migration without the read switch would show box A's name to a reader of box B, and a forget on the old model with a remember on the new one would leave data behind in the new tables. Commits inside the PR, each with its own tests:
   a. Migration: copy into the unified tables, identity merges, exact full name merges, review list, name rows, repoint, self-loop archive. Tests on a seeded two-box database, run twice, and an unmerge round trip.
   b. Reads: candidate lookup, visible entities, display name, edge and commitment names, `path`, `identity_of`, redirect resolution.
   c. Intake writes: attach through visible names, add the name row for the box, and the kind rule (Kind section of the spec).
   d. Merge, move and forget on the unified model, including `unmerge` and the review tools. `forget` over migrated data must leave 0 rows in both models.
   e. Drop the old tables, rename the unified tables to their final names, and remove `identity_links`. This commit is last.
   Tests that must be in the PR: forget over migrated data leaves 0 rows, the end-to-end test with two connections and different boxes runs over migrated data, a migration run twice is idempotent, an unmerge round trip matches its snapshot, and the 100-parameter limit is on in the test database.
   Before deploy, an export of the whole brain is taken as a backup.
4. **Owner review.** Review tools and the brief count if not in PR 3 (absorbed in 3d).

**Dependency.** PR 3 comes after track-x's relationships auto-accept PR (#319, merged) and the 100-parameter limit (#323, merged), and merges main before it opens.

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

## Order inside PR 3

1. Create the new tables and copy aside the old ones (ADR 0008 pattern).
2. Automatic merges from `identity_links`, with redirects.
3. Name rows from the old entities.
4. Candidate list.
5. Repoint, then self-loop cleanup logged to audit.
6. Drop the old tables, rebuild the search index.

## Uniqueness check

PR 3's migration groups and checks by normalized name, not by the stored `canonical_name`. Its red test is listed in the test plan: a case variant in one box is one group on the review list.

## Rollback

PR 3 runs in one transaction. If any step fails the database is unchanged. After PR 3 each automatic merge is reversible with `unmerge` (PR 6), and every removed id maps to its survivor, so a merge can be undone even before PR 6 by rebuilding from the backup tables until they are dropped in PR 6.

## Open questions for the owner

Resolved on 2026-12-23: display name is the most-mentioned visible box, ties to the oldest; alias-only matches stay on the review list; candidates can be approved in batches (by person, or all of one kind) as well as one by one; automatic exact full name merges are marked and reversible; the merged-automatically count shows in `brief` and `status` for the owner.

