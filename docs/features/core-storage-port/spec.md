# Core storage port: libs/core knows no storage engine

**Status:** Draft
**Tier:** 🔴
**Owner approval:** pending
**ADRs:** [0036](../../adr/0036-core-holds-no-storage-engine.md) (proposed); builds on [0004](../../adr/0004-one-durable-object-sqlite-database-per-owner.md), [0030](../../adr/0030-dependency-rule-and-composition-root.md), [0035](../../adr/0035-no-third-party-in-the-core.md)
**Not changing:** the SQL that runs today, the tables, the indexes, the migration order, the tool surface, the protocol text, and the owner's data. The refactor moves where the SQL lives and who calls it, nothing else.

## Problem

`libs/core/src` holds 42 modules that build SQLite statements on main: 17 schema modules, the migration list, the `SqlDatabase` port, the barrel, and 22 query and write modules. The `edge_jobs` migration that track-r adds makes 43. Core therefore knows the storage engine: its `fts5` virtual tables, `json_each`, `json_group_array`, `rowid` and `ON CONFLICT` clauses, and the table names. The application layer also builds statements from core: outside core, the word `SqlDatabase` appears 165 times and `SqlStatement` 57 times (in 18 non-test files), and 38 non-test files call 139 distinct statement-builder names.

Consequences today:

- Changing the engine, or testing core without it, means touching the domain.
- Core's domain types and its SQL are edited in the same files, so a domain rule change can break a query and the reverse.
- The application layer composes SQL text, so the Worker, the e2e harness and the tests all depend on the dialect.

## Goals

1. `libs/core/src` contains no SQL text and no import of `SqlDatabase`, `SqlStatement` or `SqlParameter`. It declares ports (repositories, read models, search indexes, a spend ledger, an audit log, a unit of work) with domain types in and out.
2. A new package, `libs/store-sqlite`, implements every port over SQLite: the schema, the ordered migration list, the statements, and the driver interface. It has no dependency on the Worker runtime; the runtime adapters (`durable-sql-database.ts`, `d1-sql-database.ts`) implement the driver interface it declares.
3. The composition roots (`apps/server/src/brain-store.ts` for the Durable Object, `apps/server/e2e/worker.ts` for the e2e Worker, and the CLI's fake server if it needs one) build the store-sqlite implementations and pass them in. Nothing else imports `libs/store-sqlite`.
4. Production behaviour stays identical: the same SQL text, the same parameters, the same transaction boundaries, the same migration order, and the same answers from every tool.
5. A gate, `no-sql-in-core`, fails the build when SQL reappears in core (see the plan, step 5).

## Non-goals

- Changing the schema or adding a migration. The first migration after the move is the next one anyone needs, as today.
- Replacing SQLite, or adding a second engine. The port makes that possible, but it is not built here.
- Moving the directory database (`apps/server/src/directory.ts`, `apps/server/migrations/*.sql`) or the other SQL that lives in `apps/server` outside core (`challenges.ts`, `connection-selection.ts`, `owner-deletion-stores.ts`, `brain-schema.ts`). They are not in `libs/core`. A follow-up can give them the same treatment, after this lands.
- Changing the Jev, TypeSafe or embedder ports. Track-t is renaming those names in core at the same time; this plan does not touch them.

## Design

### Where each module goes

Core keeps the domain. For each aggregate, the port lives in core and the SQL lives in store-sqlite.

| Aggregate | Ports in core | SQL moves to store-sqlite |
| --- | --- | --- |
| Boxes | `BoxRepository` | `boxes.ts` statements, `boxes-schema.ts` |
| Sources and import | `SourceRepository`, `ImportRepository` | `import-statements.ts`, `not-imported-statements.ts`, `source-page.ts`, `verification-statements.ts` (source side) |
| Move and restore | `SourceMoveRepository`, `RestoreRepository` | `move-statements.ts`, `restore-statements.ts`, `restore-schema.ts`, `provenance-schema.ts` |
| Graph | `GraphRepository` (entities, facts, edges, identity links, mentions, enrichment queue) | `graph-queries.ts`, `graph-writes.ts`, `graph-schema.ts` |
| Handoffs | `HandoffRepository` | `handoff-statements.ts`, `handoff-schema.ts` |
| Media | `MediaJobRepository`, `MediaPreparationRepository`, `MediaSplitRepository`, `MediaTextRepository` | `media-job-statements.ts`, `media-preparation-statements.ts`, `media-split-statements.ts`, `media-text-statements.ts`, and the media schemas |
| Search | `LexicalIndex` (passages and titles), `VectorIndex` (chunk vectors and backfill) | `search-sources.ts`, `search-passages.ts`, `hybrid-sources.ts`, `source-vectors.ts`, `title-index-schema.ts`, `sources-index-schema.ts`, `source-chunk-schema.ts`, `source-embedding-failure` schema |
| Read models | `RoleReadModel` (role queues, timelines, current facts, audit reads), `HarnessReadModel` (brief counts) | `role-queries.ts`, `harness-queries.ts` |
| Export | `ExportRepository` (paged records, counts, marks) | `export-records.ts` |
| Spend | `SpendLedger` (already a port; `memorySpendLedger` stays in core) | `sqlSpendLedger` in `spend-ledger.ts` |
| Verification | `VerificationRepository` | `verification-statements.ts`, `verification-schema.ts` |
| Schema | none in core | every `*-schema.ts`, the `SCHEMA_MIGRATIONS` list (including the spend-ledger table defined in `schema-migrations.ts`) |
| Driver | none in core | `SqlDatabase`, `SqlStatement`, `SqlParameter`, the driver interface, `node-sqlite-database.ts` (test) |

### Ports

Each port takes named parameters, returns domain types, and never exposes a row shape or SQL. The domain types already exist in core (`SourceSummary`, `BoxRecord`, `ExportRecord`, `ProposedFact`, `MediaJob` and so on); the port returns them.

- `BoxRepository`: `visibleBoxes({ scope })`, `boxBySlug({ scope, slug })`, `createBox({ box })`, `renameBox({ slug, name })`, `setBoxRestriction({ slug, restricted })`, `archiveBox({ slug })`. The visibility rule is a domain function (`boxVisibility` returns a predicate, not an SQL fragment); the adapter turns it into SQL.
- `SourceRepository`: `readableSourceBy({ scope, reference })`, `saveSource({ source })`, `supersedeSources({ sourceIds })`, `sourcePage({ scope, sourceId })`, `unverifiedSources({ scope, limit })`, `recordVerification({ sourceId, verdict })`. Cross-aggregate writes (a source plus its entities) go through the unit of work.
- `GraphRepository`: `factById`, `timeline({ scope, entityId })`, `truthAt({ scope, instant })`, `openCommitments({ scope })`, `paths({ scope, from, to })`, `neighbors({ scope, entityId })`, `resolveEntity({ scope, alias })`, `insertFacts({ facts })`, `correctFact`, `reviewFact`, `insertEdge`, `reviewEdge`, `linkIdentity`, `mergeEntities`, `forgetSource`.
- `MediaJobRepository`: `dueJobs({ instant, limit })`, `markFinished({ jobId, outcome })`, `reschedule({ jobId, instant })`, `hold({ jobId, reason })`, `retryFailed({ scope })`, `counts({ scope })`. The state transitions (which state a job may move from) are a domain rule in core; the adapter's conditional `UPDATE ... WHERE state = ?` implements it.
- `LexicalIndex`: `searchPassages({ scope, terms, limit })`, `searchTitles({ scope, terms, limit })`, `indexText({ sourceId, text })`.
- `VectorIndex`: `nearest({ scope, vector, limit })`, `storeChunks({ sourceId, chunks })`, `unembeddedSourceIds({ scope, limit })`, `recordFailure({ sourceId, retryAt })`, `backfillCursor`. The cosine maths stays in core (today it is already in JavaScript); only the storage moves.
- `RoleReadModel`, `HarnessReadModel`, `ExportRepository`, `VerificationRepository`, `SpendLedger`: one method per current query, named after the question it answers.
- `AuditLog`: `record({ entry })`, `recentReads({ scope, limit })`, `rateLimitWindow({ key, instant })`.
- `SchemaMigrator`: not a core port. store-sqlite exports `BRAIN_MIGRATIONS` and an `applyBrainSchema` that the Durable Object already calls. Core does not know that migrations exist.
- `UnitOfWork`: `commit({ operations })`, where each operation is a command value that a repository produces (`repository.insertFacts(...)` returns an operation, or a repository method takes the unit). See "Transactions" in the plan.

### Data flow

Request → tool (apps/server) → port method (core, domain types) → store-sqlite adapter (SQL) → driver (`ctx.storage.sql` or D1). Results come back as domain types. The tool layer never sees a statement.

### Interfaces

Each port is exported from `libs/core/src/ports/` (one file per aggregate) and implemented by a class or factory in `libs/store-sqlite/src/` (one file per aggregate, named `<aggregate>-repository.ts`). Factories take named parameters: `createGraphRepository({ driver })`.

### Failure handling

A port method that today fails with a SQL error keeps failing with the same error type at the adapter boundary (the adapter wraps it in the existing typed errors, such as `SpendCapReachedError`, `EmbeddingFailedError`, `BrainSchemaError`). No new error is added to a path that did not have one.

## Open questions → answers

| Question | Options | Owner's answer | Date |
| -------- | ------- | -------------- | ---- |
| Is the unit of work an interactive transaction or a batch of operations? | interactive (`transaction(async tx => ...)`), or batch of commands | pending | |
| Does store-sqlite live in `libs/` or in `apps/server`? | `libs/store-sqlite` (proposed), `apps/server/src/store/` | pending | |
| Are the directory database and the other `apps/server` SQL in this plan? | in this plan, or a follow-up | proposed: follow-up | |

## Test strategy summary

Core tests run against in-memory implementations of the ports. store-sqlite has a contract suite that every port implementation passes, run against node:sqlite in CI and against the Durable Object in the Worker tests. A golden-SQL test records the statements each port call emits, so a refactor that changes a statement fails the test. See `test-plan.md`.
