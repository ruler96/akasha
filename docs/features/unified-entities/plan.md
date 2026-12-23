# Unified entities: plan

Decision: [ADR 0041](../../adr/0041-one-person-across-boxes.md). Spec: [spec.md](spec.md). Tests: [test-plan.md](test-plan.md).

This PR is docs only. No code moves until the owner approves the plan. Merge, move and forget code (`merge_entities`, `move_sources`, `forget`) is not touched before PR 5, because other tracks are working in those areas.

## Split into small PRs

This PR is docs only. No code moves until the owner approves the plan. Merge, move and forget code (`merge_entities`, `move_sources`, `forget`) is not touched before PR 5, because other tracks are working in those areas.

**Dependency.** PR 3 changes the `edges` key and the edge reads, so it comes after track-x's relationships auto-accept PR (branch `feat/relationship-auto-accept`), which also touches edges. PR 3 merges main after that PR lands, not in parallel with it. #319 has landed, so PR 2 needs no wait.

Each PR keeps the app working on its own. The schema change lands with its migration, and every read keeps its current filter until its PR switches it.

1. **Docs (this PR).** ADR 0041, feature docs, index rows, and a status line on ADR 0008.
2. **Safe slice: SQL fold and empty tables.** `foldedNameSql` generates the accent and case fold in SQL from the same Latin-1 table as `normalizeText`, tested for equality on a corpus. The four new tables (`entity_names`, `entity_redirects`, `entity_merge_candidates`, `merged_edge_archive`) are created empty, with enum CHECKs and their box keys. Nothing reads or writes them, and no existing row changes, so behaviour is unchanged. The migration pin is updated for the appended entry, and the brain-schema rewind lists drop the new tables.
   **Why the data step is not here.** The data migration rewrites `entities`, `facts`, `edges` and `identity_links`. Today's reads still filter by box on those rows and show `entities.canonical_name`, so a migration that runs before the read switch would show box A's name to a reader of box B. The data step moves to PR 3.
3. **Data migration and read switch, together.** One PR, one deploy, never one without the other. The migration (spec, Migration steps 1 to 8: copy, identity merges, exact full name merges, review list, name rows, repoint, self-loop archive, drop the old tables) runs in the same change as the reads that use its tables: candidate lookup, visible entities, display name, edge and commitment names, `path`, `identity_of`, redirect resolution. Store tests on a seeded two-box database, run twice, plus an unmerge round trip. The end-to-end test with two connections and different boxes runs against the migrated data, not only fresh data.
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

