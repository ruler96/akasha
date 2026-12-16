# A Durable Object fails its first call with SQLITE_AUTH when its schema is versioned by a PRAGMA

- Date: 2026-12-16
- Inspired by: ported with the harness from todz, where it was recorded in 2026-10 and 2026-11
- Revisited: 2026-12-16 - carried into this repository; still true

## Signal

`ctx.storage.sql.exec('PRAGMA user_version')`, reading or writing, throws `not authorized: SQLITE_AUTH`, so a constructor that versions its schema that way breaks every call to the object.

## Cause

Durable Object SQLite runs behind an authorizer that allows only a short list of PRAGMAs; `user_version` is not on it.

## Do

Keep the schema version in a one-row table of the object's own database, read and written inside the same `blockConcurrencyWhile` that applies the schema. Check a PRAGMA in a spike before a spec relies on it.

## Anchor

`docs/adr/0004-one-durable-object-sqlite-database-per-owner-behind-a-d1-directory.md`
