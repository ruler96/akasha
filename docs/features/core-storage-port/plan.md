# Plan: core storage port

**Spec:** [spec.md](spec.md)
**Tier:** 🔴
**Seam:** `libs/core/src` (42 SQL-bearing modules on main, 43 with `edge_jobs`), `apps/server/src/adapters/brain-schema.ts`, `apps/server/src/brain-store.ts`, `apps/server/src/adapters/durable-sql-database.ts`, `apps/server/src/adapters/d1-sql-database.ts`, `tools/architecture`.
**Phase:** 1 of 2. This document is the plan only; no code is changed by it.

## Inventory

Counts come from `main` at `3abfcce`, excluding test files, plus the `edge_jobs` migration that track-r lands (see the edge rows below). "Callers" are the non-test files outside `libs/core` that import the module's exports (directly or through the `@akasha/core` barrel). The schema modules have no direct callers: they are reached only through `schema-migrations.ts`.

### Schema and migration (21 files)

Only DDL moves. `import-item-schema.ts` and `path-schemas.ts` are zod validators (`factSchema`, `boxSlugSchema`, `mediaSha256Schema` and others) that server, client, CLI and core read; they stay in core and are not in the table below.

| File | Kind | Exports | Callers |
| ---- | ---- | ------- | ------- |
| `schema-migrations.ts` | migration list | `SCHEMA_MIGRATIONS` (19 ordered entries on main, 20 with `edge_jobs`; defines the spend-ledger table inline) | 1 (`apps/server/src/adapters/brain-schema.ts`) |
| `boxes-schema.ts` | schema | `BOXES_SCHEMA_SQL`, `sqlList` | 0 direct |
| `embedding-failure-schema.ts` | schema | `SOURCE_EMBEDDING_FAILURE_SCHEMA_SQL` | 0 direct |
| `enrichment-backfill-schema.ts` | schema | `ENRICHMENT_BACKFILL_SCHEMA_SQL` | 0 direct |
| `graph-schema.ts` | schema | `GRAPH_SCHEMA_SQL` (declares a `search_index` fts5 table) | 0 direct |
| `handoff-schema.ts` | schema | `HANDOFFS_SCHEMA_SQL` | 0 direct |
| `media-held-schema.ts` | schema | `MEDIA_HELD_SCHEMA_SQL` | 0 direct |
| `media-jobs-schema.ts` | schema | `MEDIA_JOBS_SCHEMA_SQL`, `mediaJobsTableSql` | 0 direct |
| `media-preparation-schema.ts` | schema | `MEDIA_PREPARATION_SCHEMA_SQL`, `MEDIA_PAGE_BATCH_SCHEMA_SQL` | 0 direct |
| `media-split-schema.ts` | schema | `MEDIA_SPLIT_SCHEMA_SQL` | 0 direct |
| `not-imported-schema.ts` | schema | `NOT_IMPORTED_SCHEMA_SQL` | 0 direct |
| `provenance-schema.ts` | schema | `PROVENANCE_SCHEMA_SQL` | 0 direct |
| `restore-schema.ts` | schema | `RESTORE_SCHEMA_SQL` | 0 direct |
| `server-schema.ts` | schema | `SERVER_SCHEMA_SQL` | 0 direct; `SERVER_SCHEMA_SQL` is referenced 7 times in `apps/server` |
| `source-chunk-schema.ts` | schema | `SOURCE_CHUNK_SCHEMA_SQL` | 0 direct |
| `sources-index-schema.ts` | schema | `SOURCES_INDEX_SCHEMA_SQL` | 0 direct |
| `title-index-schema.ts` | schema | `TITLE_INDEX_SCHEMA_SQL` (fts5) | 0 direct |
| `edge-jobs-schema.ts` | schema | `edge_jobs` table with `CHECK` on state and attempts, unique index `edge_jobs_by_key`, index `edge_jobs_by_state`. Added by track-r's P2 PR; listed last in `SCHEMA_MIGRATIONS` | 0 direct |
| `verification-schema.ts` | schema | `VERIFICATION_SCHEMA_SQL` | 0 direct |

### Driver and barrel (2 files)

| File | Kind | Exports | Callers |
| ---- | ---- | ------- | ------- |
| `sql-database.ts` | driver port | `SqlDatabase`, `SqlStatement`, `SqlParameter` | 18 (both runtime adapters, `context.ts`, `intake.ts`, the handoff, media and entity modules, `apps/server/e2e/worker.ts`) |
| `index.ts` | barrel | re-exports all of the above | every app through `@akasha/core` |

### Statement and query modules (22 files)

| File | Kind | Exports (summary) | Callers |
| ---- | ---- | ----------------- | ------- |
| `boxes.ts` | query + write | `boxVisibility`, `visibleBoxesStatement`, `visibleBoxBySlugStatement`, `create/rename/setRestriction/archiveBox` statements | 16 |
| `import-statements.ts` | write | `currentSourceByReferenceStatement`, `supersedeSourceStatements`, `registerMediaStatement`, `acceptProposedStatements`, `sourceMediaStatements` | 5 |
| `not-imported-statements.ts` | write + query | `recordNotImportedStatement`, `notImportedPageStatement`, `purgeExpiredNotImportedStatement` | 2 |
| `source-page.ts` | query | `readSourcePage`, `readSourcePassages`, `readSourcesPassages` | 2 |
| `verification-statements.ts` | query + write | `unverifiedSourcesStatement`, `sourceVerifiedStatement`, `recentVerificationsStatement` | 3 |
| `move-statements.ts` | write | `sourceChainStatement`, `moveCollisionStatement`, `moveSourcesStatements` | 3 |
| `restore-statements.ts` | write | `restoreBatchStatements`, `openRestoreSessionStatement`, `closeRestoreStatements`, `restoreExternalReferences` | 1 (`owner-restore-tools.ts`) |
| `export-records.ts` | query (paged) | `exportRowsStatement`, `exportCountStatement`, `exportMarkStatement`, `exportPage`, cursor encode/decode | 16 (including `libs/client`, `tools/cli`) |
| `graph-queries.ts` | query | `timelineStatement`, `truthAtStatement`, `pathsStatement`, `neighborEdgesStatement`, `searchStatement`, `passagePositionsStatement` and 20 more | 5 |
| `graph-writes.ts` | write | `insertFactStatements`, `correctFactStatements`, `reviewFactStatement`, `mergeEntitiesStatements`, `forgetSourceStatements`, `insertEdgeStatement`, `linkIdentityStatement` and 15 more | 10 |
| `handoff-statements.ts` | write + query | `insertHandoffStatement`, `visibleHandoffsStatement`, `closeHandoffStatement`, `recordPickupStatements` | 3 |
| `role-queries.ts` | query | `roleTimelineStatement`, `roleCurrentFactsStatement`, `roleOpenCommitmentsStatement`, `readableSourceStatement`, `readAuditStatement`, `auditStatement`, `recentReadsStatement` and 15 more | 19 |
| `harness-queries.ts` | query | `roleRecentFactsStatement`, `boxCountsStatement` | 1 |
| `hybrid-sources.ts` | query | `hybridSearchSources`, `vectorQueryOf` (uses `json_each`) | 1 |
| `search-sources.ts` | query | `searchSources` | 1 |
| `search-passages.ts` | query (via `graph-queries`) | `passageSourceIds` | 0 |
| `source-vectors.ts` | write + query | `backfillSourceVectors`, `vectorSourceIds`, `unembeddedSourceCount`, `nextSourceRetryAt`, `createSourceVectorCache` (uses `rowid`, `json_group_array`) | 5 |
| `media-job-statements.ts` | write + query | 33 statement factories: due, pending, attention, held, unsupported, finish, reschedule, retry, requeue, progress | 10 |
| `media-preparation-statements.ts` | write + query | `queueMediaPreparationStatement`, `doneMediaPreparationStatement`, `mediaRenditionStatement`, `failPendingMediaJobsStatement` and 11 more | 6 |
| `media-split-statements.ts` | write + query | `splitProgressStatement`, `saveSplitProgressStatement`, `splitSiblingsStatement`, `descendantSourcesStatement` | 3 |
| `media-text-statements.ts` | write + query | `sourceTextStatement`, `indexExtractedTextStatements`, `extractedFlagStatements`, `holdReasonOf` | 3 |
| `spend-ledger.ts` | port + SQL impl | `SpendLedger` (port), `memorySpendLedger` (core), `sqlSpendLedger` (SQL) | 5 (`brain-store.ts`, `context.ts`, `harness-tools.ts`, `typesafe-jev-verifier.ts`, `libs/jev-client`) |

Totals: 21 + 2 + 22 = 45 files with the edge schema. Without it (main at `3abfcce`), 20 + 2 + 22 = 44 files. The count in the table headings above is the one on main, with `edge_jobs` added. Outside core, 139 distinct statement-builder names are called. The core test suite has 19 test files that contain raw SQL keywords, and `libs/core/src/media-sniff.test.ts` uses `node:sqlite` directly; `libs/core/test/node-sqlite-database.ts` is the shared test driver.

Two facts the plan depends on:

- `search_index` (fts5) is declared in both `boxes-schema.ts` and `graph-schema.ts` (`IF NOT EXISTS`). The move keeps both byte-identical; de-duplicating is a separate change after the move.
- SQLite-only features in core: `fts5` `MATCH`, `json_each`, `json_group_array`, `rowid` (16 uses), `ON CONFLICT` (5), `INSERT OR` (12), `WITH RECURSIVE` (3), `strftime` (2), `RETURNING` (1), `GLOB` (1). None may leak through a port.

## Hard constraints

### 1. Migrations stay append-only and in order

- The list is `SCHEMA_MIGRATIONS` (19 entries on main; 20 once `edge_jobs` lands). `applyBrainSchema` tracks progress as an integer and runs `migrations.slice(applied)`. The index is the identity, so the moved list must be the same entries in the same order, byte for byte.
- The list moves to `libs/store-sqlite/src/migrations/` in PR 9. A test pins the count (20 after `edge_jobs`), the order (by entry name) and a SHA-256 of each entry's text, taken from `main` before the move. Any change to the list fails that test.
- No migration is added, edited or reordered by this work. The next real schema change is a new entry at the end, as today.
- `applyBrainSchema` and the `schema_version` table stay as they are; they move with the list because they are storage behaviour, not domain behaviour.
- The spend-ledger table defined inline in `schema-migrations.ts` moves with the list.

### 2. Transactions

Today `SqlDatabase.transaction(statements[])` is an atomic batch of statements that were built before the call. The Durable Object runs it inside `storage.transactionSync`, synchronously (`durable-sql-database.ts:26`); D1 runs it as a batch. There is no interactive transaction. 47 call sites use `.transaction(` (`apps/server` only; `handoff-tools.ts:192` and `:232` and `challenges.ts:32` are examples).

- The unit of work is a batch of **operations**, not SQL: `UnitOfWork.commit({ operations })`, where each operation is a value produced by a repository (`GraphRepository.insertFacts` returns an operation without running it). The store-sqlite adapter turns the operations into statements and runs them in one batch, exactly as today.
- Read-then-write sequences keep their current order: reads happen before the commit and the commit is unchanged. Any sequence that reads inside today's batch is listed in PR 2's audit and gets the same treatment as today, not a new interactive transaction.
- No new transaction shape is introduced. The race windows that exist today are listed in the audit and left as they are; this change does not claim to fix them.
- Each PR that touches a transaction keeps the same statements in the same order. The golden-SQL test (test plan, section "Golden SQL") checks this.

### 3. Test helpers and fakes

- `libs/core/test/node-sqlite-database.ts` moves to `libs/store-sqlite/test/`. Core's tests stop importing it.
- Core's domain tests use **in-memory port implementations** (`libs/core/test/memory/`), one per port. Each memory implementation is checked against the same contract suite as the SQLite one, so a fake cannot drift silently.
- The 19 core test files that use raw SQL are split: the ones that test storage move to store-sqlite; the ones that test domain rules switch to the memory ports.
- `apps/server/test/brain.ts` and `seed.ts` call statement factories to seed data. They switch to repository calls in the PR that moves that aggregate.
- Fixtures `libs/core/test/box-fixture.ts` and `graph-fixture.ts` build rows today; they become builders of domain values, and the store-sqlite test helper inserts them.

### 4. Performance does not regress

- Every port method maps to the same statement(s) the caller runs today. No query is split, merged or re-ordered; a method that today runs one `SELECT` runs one `SELECT`.
- No N+1: a list method that today uses `json_each` for a set of ids keeps that shape. Row-to-domain mapping is linear and happens once per row.
- Paged reads (`exportPage`, `notImportedPage`, `sourcePage`) keep their page size and cursor.
- Baselines are taken on `main` before PR 2: statement count and SQL text per scripted scenario (the golden test), `EXPLAIN QUERY PLAN` for the hot queries (visible boxes, role queues, hybrid search, vector backfill), and the search-latency measurement in `docs/features/search-latency`. Each PR that touches search or vectors (PR 7) reruns the latency measurement. The acceptance threshold is set by the owner before PR 7 (open question).

## PR split

Each PR is green on its own, leaves production behaviour identical, and keeps the migration test passing. Dependencies run top to bottom.

| PR | Scope | Depends on | Notes |
| -- | ----- | ---------- | ----- |
| 0 | Done (#168): golden-SQL capture, statement counts, query plans, migration pin | none | |
| 1 | Spend ledger SQL: move `sqlSpendLedger` and its SQLite test to `libs/store-sqlite`; core keeps the `SpendLedger` port, `memorySpendLedger` and the contract suite | 0 | The only SQL move that needs no statement module to leave core first: `spend-ledger.ts` is the single file that takes the driver type. `libs/jev-client` keeps importing the port from core. |
| 2 | Boxes aggregate: `BoxRepository` port (reads, create, rename, restriction, archive; each write carries its audit entry and runs in one transaction); `boxes.ts` statements and the box-only SQLite tests (`boxes.test.ts`, `boxes-migration.test.ts`) move to `libs/store-sqlite`; apps switch to the port. `UnitOfWork` is deferred to PR 3 (first multi-statement write without an audit pair). `boxVisibility` stays in core until PR 4/8 | 1 | Largest surface: `visibleBoxesStatement` is referenced 21 times outside core. Core tests that seed boxes keep `box-fixture.ts` with its own test-only insert; the fixture goes when the last core database test leaves. Transaction audit lives here. |
| 3 | Sources and verification: `SourceRepository`, `ImportRepository`, `VerificationRepository`; `import-statements.ts`, `not-imported-statements.ts`, `source-page.ts`, verification statements and their SQLite tests move | 2 | |
| 4 | Graph: `GraphRepository` (facts, entities, edges, identity links, merges, forget); `graph-queries.ts` and `graph-writes.ts` move with their tests. Also the edge job port (`EdgeJobRepository`) and the six edge statements from track-r's `apps/server/src/edge-job-statements.ts` | 3 | Any edge statement module that exists when PR 4 starts moves with the graph statements. Track-r's edge SQL is in `apps/server/src/edge-job-statements.ts` (branch `edge/p4`, commit `52ed897`, not yet pushed). `edge-jobs-schema.ts` stays in core until the schema PR (PR 9). Forgetting a source also deletes its `edge_jobs` rows (track-r's forget change in #183): that delete is a graph-side write inside the forget operation, so it moves with `forgetSourceStatements` behind `GraphRepository.forgetSource`, in the same batch and order as today. |
| 5 | Move, restore and export: `SourceMoveRepository`, `RestoreRepository`, `ExportRepository`; `move-statements.ts`, `restore-statements.ts`, `export-records.ts` and their SQLite tests move | 4 | `restore-statements.ts` writes across sources and graph; the unit of work carries it. |
| 6 | Media: `MediaJobRepository`, `MediaPreparationRepository`, `MediaSplitRepository`, `MediaTextRepository`; held and attention views; their SQLite tests move | 5 | Largest module (`media-job-statements.ts`, 33 factories). Split into sub-PRs if it exceeds review size. |
| 7 | Search and vectors: `LexicalIndex`, `VectorIndex`; `search-sources`, `search-passages`, `hybrid-sources`, `source-vectors` and their SQLite tests move | 6 | Rowid stays inside the adapter; the port identifies chunks by domain ids. Latency measurement required. |
| 8 | Read models, audit and handoffs: `RoleReadModel`, `HarnessReadModel`, `AuditLog`, `HandoffRepository`; `role-queries.ts`, `harness-queries.ts`, `handoff-statements.ts` and their SQLite tests move | 7 | Last aggregate PR, since these join every aggregate. |
| 9 | Schema and migration list: every `*-schema.ts` that holds DDL (`import-item-schema.ts` and `path-schemas.ts` are zod validators used by server, client, CLI and core, and stay in core), `schema-migrations.ts` (including the inline spend-ledger table) and `edge-jobs-schema.ts` move to `libs/store-sqlite`, byte-identical; `brain-schema.ts` imports `BRAIN_MIGRATIONS` from the store package; the migration pin moves with them | 8 | Only possible now: once no core test needs a database, nothing in core reads the list. The migration pin, the schema-equivalence test and the golden snapshot must stay green. |
| 10 | Driver types: `SqlDatabase`, `SqlStatement`, `SqlParameter` and `node-sqlite-database.ts` leave core; `libs/core/src` has no SQL module and no driver import | 9 | |
| 11 | Gate `no-sql-in-core`: failing fixtures first (red commit), then the rule passing on `main` | 10 | Lands last so it can fail the build when SQL returns. |
| 12 | Apps SQL outside core: `apps/server/src/directory.ts`, `challenges.ts`, `connection-selection.ts`, `owner-deletion-stores.ts`, `brain-schema.ts` (after PR 9) and the D1 migrations, through the same ports | 11 | Follow-up named in the spec; after the gate so all SQL ends in `libs/store-sqlite`. |

Each PR (except 0 and 11) follows the same pattern: the port and its memory implementation in core, the store-sqlite implementation with byte-identical statements, the SQLite-backed tests moved to `libs/store-sqlite/test`, the callers switched to the port, the contract suite extended for the aggregate, and the golden test unchanged. Core keeps only tests that run against the memory fakes and the shared contract suite; no core test imports `libs/store-sqlite` or needs a database at any point, because the import rule applies to test files too.

## Gate: `no-sql-in-core`

Lives in `tools/architecture`, runs in the `architecture` gate, and is AST-based (TypeScript compiler API), so comments and identifiers are ignored.

Rules:

1. **Literal rule.** A string literal, no-substitution template, or template span in `libs/core/src` (non-test files) that contains an uppercase SQL statement keyword (`SELECT`, `INSERT`, `UPDATE`, `DELETE FROM`, `CREATE TABLE|VIRTUAL|INDEX`, `ALTER TABLE`, `WITH RECURSIVE`, `PRAGMA`) fails. Matching is case-sensitive on the keyword, so user-facing prose such as "delete the source" or "select a box" does not match.
2. **Shape rule.** A literal that starts with a statement keyword in any case (`select`, `insert`, `update`, `delete`, `with`, `pragma`) followed by whitespace, or that contains `FROM <word> WHERE` in any case, fails. This catches lowercase SQL. It is checked against the fixtures for prose false positives.
3. **Import rule.** An import of `SqlDatabase`, `SqlStatement` or `SqlParameter` from any file under `libs/core/src` fails. An import of `libs/store-sqlite` from `libs/core` fails (the existing dependency rule already limits `libs/*` to core; this makes the direction explicit).
4. **Allow-list.** Zero entries. The gate may not gain an entry; the rule is removed only by an ADR.

Fixtures (failing, under `tools/architecture/fixtures/no-sql-in-core/`, excluded from compilation): one file per rule with a SELECT, an INSERT, a lowercase `select ... from ... where`, a `PRAGMA`, an import of `SqlStatement`, and an import of `libs/store-sqlite`; plus a passing fixture with prose ("delete the source", "select a box", "update the fact") and a `TODO` comment that mentions SELECT. The gate test asserts each failing fixture is reported and the passing one is not.

## Risks

1. **Behaviour drift in composed statements.** `move-statements.ts`, `restore-statements.ts` and `graph-writes.ts` build batches that span aggregates. Mitigation: golden SQL per scenario, and the unit of work carries the same order.
2. **Transaction semantics.** The batch model matches today's code only where today's code already builds its batch before committing. Mitigation: the audit in PR 2 lists every `transaction(` call site with its reads; any site that reads inside the batch is flagged and handled before its aggregate moves.
3. **Fakes diverge from SQL.** Core tests could pass on a memory port that behaves differently from SQLite. Mitigation: the shared contract suite runs against both implementations for every port.
4. **Churn in `apps/server`.** 18 non-test files outside core name the SQL types and 38 name statement builders (139 distinct builder names in total, counting tests excluded). Other tracks change the same files. Mitigation: short-lived PRs, rebase before each push, and the strangler order above (one aggregate per PR).
5. **Row mapping cost.** Mapping rows to domain objects can add allocation on large reads (vector backfill, export pages). Mitigation: keep paging and streaming shapes; measure in PR 7 and in the export tests.
6. **Migration list changed by accident.** A stray edit reorders entries and existing brains apply the wrong schema. Mitigation: the migration pin in PR 0, which must stay green in every PR.
7. **Rowid and fts5 leakage.** `rowid` is the chunk identity in the vector cache. If it reaches a port, the port becomes SQLite-shaped. Mitigation: adapter-only identity, named mapping in store-sqlite.
8. **Scope creep into the directory and `apps/server` SQL.** `directory.ts`, `challenges.ts`, `connection-selection.ts`, `owner-deletion-stores.ts` and `brain-schema.ts` also build SQL. They are out of scope (spec, non-goals) and tracked as a follow-up.
9. **Sequencing with track-t.** Track-t is removing the Jev and TypeSafe names from core in three PRs. PR 1 and later touch the same files. Track-t's PR C merged at `182a12c`, so this no longer blocks; track-t's remaining work must still be rebased onto.

## Open questions

See the table in `spec.md`. Resolved for PR 2: the store-sqlite location, and the box repository shape. The unit of work shape is decided (batch of operations) and lands in PR 3.
