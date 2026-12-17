# A test that catches an error thrown across Durable Object RPC still fails the whole Vitest run

- Date: 2026-12-16
- Inspired by: ported with the harness from todz, where it was recorded in 2026-10 and 2026-11
- Revisited: 2026-12-16 - carried into this repository; still true

## Signal

A test awaits a Durable Object stub method that throws, catches the rejection and asserts on it, and passes; yet the run ends red with an unhandled error and `uncaught exception; source = Uncaught (in promise)`. The caught error has lost its class and its own fields.

## Cause

workerd reports an exception thrown inside the Durable Object as uncaught in the object's own context before the caller's promise rejects, and the Workers Vitest integration turns that report into an unhandled error of the run. RPC serialises only the message and a built-in error type.

## Do

Make expected failures values, not throws. Assert a throw that only a caller's bug can cause with `runInDurableObject` from `cloudflare:test`, calling the method on the instance instead of through the stub.

## Anchor

`docs/adr/0004-one-durable-object-sqlite-database-per-owner-behind-a-d1-directory.md`
