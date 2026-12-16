# Durable Object SQLite fails a six-term UNION with "too many terms in compound SELECT"

- Date: 2026-12-16
- Inspired by: the erasure sweep of entities in `libs/core/src/graph-writes.ts`
- Revisited: 2026-12-16 - found while writing the sweep

## Signal

A statement that joins six or more SELECTs with `UNION` fails inside a Durable Object with `too many terms in compound SELECT`. The storage adapter turns it into the generic `Storage error`, so the cause is hidden unless the raw error is logged once while debugging.

## Cause

Durable Object SQLite caps a compound SELECT at 5 terms.

## Do

Replace the UNION of reference checks with one `NOT EXISTS` clause per table, chained with `AND`. Check a statement in a spike before a spec relies on it.

## Anchor

`libs/core/src/graph-writes.ts` (`unreferencedEntityCondition`) and `libs/core/test/graph-writes.test.ts` ("erasure of entities").
