# 0043. Database access happens only in an adapter

- Status: Accepted (owner decision 2026-12-25)
- Date: 2026-12-25
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Relates to: [ADR 0030](0030-dependency-rule-and-composition-root.md), [ADR 0035](0035-no-third-party-in-the-core.md), [ADR 0036](0036-core-holds-no-storage-engine.md)

## Context

The dependency rule keeps I/O at the edge, and the core holds no storage engine. But SQL and database bindings still appear in business code, in composition-root scripts, in e2e helpers, and in tests outside the adapters. The `no-sql-in-core` rule only covers `libs/core`, and it is not wired yet.

## Decision

1. Nothing accesses a database directly outside an adapter. A repository or store is a port in a `*-port.ts` file; only an adapter implements it, and the adapter holds no business rules.
2. The `database-access` rule of `tools/architecture` fails a file outside an `adapters/` folder or a `libs/` adapter package when it names a database type or API (`D1Database`, `D1PreparedStatement`, `SqlStorage`, `DurableObjectStorage`, `KVNamespace`, `R2Bucket`, `SqlDatabase`, `SqlStatement`, `SqlParameter`, `.storage.sql`, `.prepare(`), or when it holds an SQL statement literal (`SELECT`, `INSERT`, `UPDATE … SET`, `DELETE FROM`, `CREATE`, `ALTER`, `WITH`, or `IN (SELECT`). Each reference counts on its own.
3. A composition root may name the binding type to build the adapter, for example `const database: D1Database = env.DB`. A query or an SQL literal in a composition root fails.
4. Apps are not exempt. An `apps/*` package with the adapter role still fails outside its `adapters/` folder. Tests count like other code; an adapter's own test lives in its adapter folder or package.
5. The rule enters the gate with its real hits recorded in the ratchet. The ratchet only shrinks, so the hits are removed by moving the access behind a port.

## Options rejected

- Counting only the SQL literal: it misses direct access through a named binding, such as a command that runs an `INSERT` through a database handle, and a query sent to an observability API.
- Counting only the binding type: it misses raw SQL that reaches a database through an untyped handle.
- Exempting `apps/server` as an adapter package: its scripts and tests issue queries directly, which is the access this rule forbids.
- A name list of files: the rule is a syntax check on every file, so new code is covered without a list.

## Consequences

The ratchet records each file's hits, currently 82 files and 646 hits on main. Each one is removed when the access moves behind a port. `no-sql-in-core` stays as the stricter check for `libs/core`.
