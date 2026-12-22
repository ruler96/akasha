# Test plan: core storage port

**Spec:** [spec.md](spec.md) · **Plan:** [plan.md](plan.md)

The change is a refactor with one hard rule: production behaviour stays identical. The tests therefore prove sameness (same SQL, same answers, same migrations, same timings within tolerance) and prove the new boundary (core has no SQL, ports are honoured by both implementations).

## Golden SQL

PR 0 records, for a fixed set of scripted scenarios, every statement the adapters emit, in order, with its parameters, and stores the result as a snapshot in `libs/store-sqlite/test/golden/`.

- Scenarios: create box, remember a source, propose and accept facts, add and review an edge, merge entities, forget a source, verify a source, move a source between boxes, restore a batch, export one page, queue and finish a media job, hybrid search, role queue read, handoff write and pickup, spend ledger record.
- Each PR that moves a module asserts the snapshot is unchanged. A changed statement, parameter or order fails the test. The snapshot is updated only by a PR that intends to change SQL, and that PR says so in its title.
- The snapshot is produced by the store-sqlite implementation and by the Durable Object harness in `apps/server` (the Worker tests), so the two paths are compared.

## Statement count and query plans

- PR 0 records the statement count per scenario. Each PR asserts the same count. An N+1 would show as a larger count.
- `EXPLAIN QUERY PLAN` for the hot queries (visible boxes by role, role queues, hybrid search with `json_each`, vector backfill, export page) is snapshotted in PR 0. Each PR asserts the same plan. A plan change is a finding, not a pass.

## Migration pin

- PR 0 pins: the count of entries in `SCHEMA_MIGRATIONS` (20 once `edge_jobs` lands, 19 on main), each entry's name in order, and a SHA-256 of each entry's text.
- Every PR runs the pin. It is the first test of the store-sqlite package.
- A test applies the full list to a fresh in-memory database and to a database at each intermediate version (`applyBrainSchema` with `applied = 0..19`), and asserts the final schema equals the pre-move schema (table and index list from `sqlite_master`).

## Contract suite

One suite per port, in `libs/store-sqlite/test/contract/` and `libs/core/test/contract/`. Each suite is a function `runRepositoryContract({ createRepository })` that is called twice: once with the store-sqlite implementation over node:sqlite, and once with the core memory implementation. Both must pass the same cases, including:

- visibility: a connection sees exactly the boxes its role and grant allow, and a restricted box is hidden from a connection without the passkey approval (ADR 0009);
- ids and order: results are ordered as today, ids are domain ids, and no rowid appears in a result;
- empty and boundary inputs: empty id lists, a limit of one, a cursor at the last page;
- errors: a missing source or box returns the same outcome (or the same typed error) as today.

The memory implementation is a fake only for core's domain tests; the contract suite is what makes it trustworthy.

## Core domain tests

- Core tests use the memory ports. No test in `libs/core/src` or `libs/core/test` imports `node:sqlite`, `SqlDatabase` or `SqlStatement` after PR 10.
- Domain rules that the SQL currently enforces (state transitions of media jobs, the spend cap, the visibility predicate, the restore order) get explicit domain tests against the memory port, so the rule is tested without SQL.

## Adapter tests (store-sqlite)

- One test file per aggregate adapter, running the contract suite and aggregate-specific cases (for example the conditional `UPDATE` of a media job only moves from the states the domain allows).
- Transaction tests: a commit of several operations is atomic (a failing operation rolls back every earlier one in the batch), in the Durable Object path and the node:sqlite path.

## Apps

- The existing `apps/server` vitest suite (809 tests on `main`) stays green in every PR. Tests that seed data with statement factories switch to repository calls in the PR that moves that aggregate; their assertions do not change.
- The `apps/server` e2e (`pnpm e2e`) stays green in every PR.
- `tools/cli` and `libs/client` tests stay green; they depend only on the export record types, which do not move.

## Performance

- The search-latency measurement in `docs/features/search-latency` is rerun before PR 2 (baseline) and in PR 7 (search and vectors). The owner sets the tolerance before PR 7; until then the rule is "no regression beyond run-to-run noise measured on `main` the same day".
- The export and vector backfill tests keep their existing scale cases (`source-vectors-scale.test.ts`) and must not slow down beyond the same tolerance.

## The gate

`no-sql-in-core` lands in PR 11 and is tested before it is enforced:

- Failing fixtures (`tools/architecture/fixtures/no-sql-in-core/`): uppercase SQL keyword literal, lowercase `select ... from ... where` literal, a template with `PRAGMA`, an import of `SqlStatement`, an import of `libs/store-sqlite` from core. The gate test asserts each one is reported with its rule name.
- A passing fixture with user-facing prose that contains the keywords in ordinary words (`delete the source`, `select a box`, `update the fact`) and a comment that mentions SELECT. The gate test asserts it is not reported.
- The gate runs on `libs/core/src` on `main` and passes with zero allow-list entries.
- The allow-list ratchet (`MAXIMUM_ALLOW_LIST_ENTRIES` in `tools/architecture/test/architecture.test.ts`) is updated to the real count in each PR that changes it, as today.

## Test list per PR

| PR | New tests | Must stay green |
| -- | --------- | --------------- |
| 0 | done (#168): golden snapshots, statement counts, query plans, migration pin | everything on `main` |
| 1 | spend ledger SQL contract on the SQLite implementation (moved test) | golden, pin, `apps/server` |
| 2 | boxes contract; visibility predicate domain tests; transaction rollback tests; transaction audit checked by a test that lists `transaction(` call sites | all above |
| 3 | sources, import, verification contracts | all above |
| 4 | graph contract (facts, edges, merges); timeline and paths with the memory port; edge job contract | all above |
| 5 | move, restore and export contracts; restore order domain tests | all above |
| 6 | media job state-transition domain tests; media contracts | all above |
| 7 | lexical and vector contracts; hybrid search golden; latency rerun | all above |
| 8 | role read model, audit and handoff contracts | all above |
| 9 | schema-equivalence test over every intermediate version; migration pin in `libs/store-sqlite` | all above |
| 10 | assertion that core has no `node:sqlite` or driver types imported | all above |
| 11 | gate fixture tests (red first, then green) | all above |
| 12 | apps SQL contracts for the directory and the owner-deletion stores | all above |

## Acceptance

- Every PR: `scripts/verify.sh all` green (nine gates), `pnpm e2e` green, golden snapshot unchanged unless the PR says it changes SQL.
- Final: `libs/core/src` contains no SQL module, the `no-sql-in-core` gate passes with zero allow-list entries, and the statement counts and query plans in PR 0 still match.
