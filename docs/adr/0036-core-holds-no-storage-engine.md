# 0036. libs/core holds no storage engine: ports in core, SQLite in libs/store-sqlite

- Status: Proposed
- Date: 2026-12-22
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [ADR 0004](0004-one-durable-object-sqlite-database-per-owner.md) (one object per owner, SQLite), [ADR 0030](0030-dependency-rule-and-composition-root.md) (the dependency rule and composition root), [ADR 0035](0035-no-third-party-in-the-core.md) (what the core may hold)

## Context

`libs/core/src` holds 42 modules that build SQLite statements: the schema, the ordered migration list, query and write statements for every aggregate, and the `SqlDatabase` port. The domain and its storage engine are in the same files. The application layer also composes statements from core, so `apps/server` and the tools depend on the dialect. A test of a domain rule needs a SQLite database.

The owner asked for a core that knows no storage engine. The schema stays exactly as it is, and the migration list stays append-only (ADR 0004).

## Decision

1. **Core declares ports, not SQL.** Repositories, read models, search indexes, the spend ledger, the audit log and a unit of work are interfaces in `libs/core/src/ports/`. They take named parameters and return domain types. Their operations are domain operations, not statements, and no port exposes a row shape or a column name.
2. **SQLite lives in `libs/store-sqlite`.** It holds the schema, the migration list and its runner, the statements, and the driver interface. It depends on core and on nothing in the Worker runtime. The Worker's `durable-sql-database.ts` and `d1-sql-database.ts` implement the driver interface it declares.
3. **Composition roots wire the implementation.** `apps/server/src/brain-store.ts` (the Durable Object) and `apps/server/e2e/worker.ts` build the store-sqlite repositories and pass them to the tools. Nothing else imports `libs/store-sqlite`.
4. **Transactions are batches of operations.** The unit of work commits a batch of operations produced by the repositories, as the SQLite batch does today. No interactive transaction is introduced. Read-then-write sequences keep their order.
5. **The gate enforces it.** A `no-sql-in-core` rule in `tools/architecture` fails when a literal in `libs/core/src` contains SQL statement keywords, or when core imports the SQL driver types or `libs/store-sqlite`. It lands last, with failing fixtures, and its allow-list starts empty.
6. **Behaviour is unchanged.** The same statements, parameters, transaction boundaries and migration order run in production. Golden snapshots pin them.

## Alternatives considered

| Option | Pros | Cons | Why not |
| ------ | ---- | ---- | ------- |
| Keep SQL in core and document the dialect | No churn | The domain stays tied to SQLite; core tests need a database | The owner asked for a core with no engine |
| Port at the row level (`query(sql)` everywhere) | Smallest change | The same SQL strings stay in core behind a different name | Does not remove the dependency |
| One big-bang refactor | One review | Unreviewable; conflicts with every track | Split by aggregate instead (plan, PR 0–11) |
| Interactive transactions in the port | Familiar to most code | Durable Object `transactionSync` is synchronous and D1 has no interactive transactions | Would change behaviour |

## Consequences

- Core tests run on in-memory ports; every port has a contract suite that both implementations pass.
- Adding or changing storage is a change in `libs/store-sqlite` and the composition root.
- The migration list moves to `libs/store-sqlite` byte-identical; a pin test guards its order and content.
- The directory database and the other SQL in `apps/server` are outside this decision and need their own record when they move.

## Evidence

- Inventory on `main` at `3abfcce`: 42 SQL-bearing modules in `libs/core/src`; 19 migrations in the ordered list; 165 occurrences of `SqlDatabase` and 139 statement-builder names outside core.
- The plan and test plan are in `docs/features/core-storage-port/`.

## Revisit when

- A second storage engine is needed, or the directory database moves into the same package.
- The unit of work needs an interactive transaction, or the Durable Object stops being single-threaded per owner.
