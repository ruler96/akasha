# Durable Object storage.deleteAll keeps a scheduled alarm, and the instance keeps running with no schema

- Date: 2026-12-18
- Inspired by: the owner deletion test that erases a brain with a scheduled alarm, and the second call on the same instance after the erase
- Revisited: 2026-12-18 - found and fixed in `BrainStore.deleteAll`

## Signal

After `ctx.storage.deleteAll()` on a brain, `storage.getAlarm()` still returns the time that was set, and a later query on the same instance fails with `Storage error`, because the tables are gone and the constructor does not run again.

## Cause

The Workers runtime keeps the alarm when storage is deleted in this path, and the schema is applied only by the constructor, which runs once per instance.

## Do

Call `storage.deleteAlarm()`, then `storage.deleteAll()`, then re-apply the schema, as `BrainStore.deleteAll` does. Test the alarm with `storage.setAlarm` before the erase and `storage.getAlarm()` after it, and test a second call on the same instance.

## Anchor

- `apps/server/src/brain-store.ts` `deleteAll`
- `apps/server/test/owner-deletion.test.ts` the brain erase test
