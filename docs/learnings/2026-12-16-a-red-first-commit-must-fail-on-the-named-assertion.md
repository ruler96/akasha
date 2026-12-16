# A red-first commit must fail on the named assertion, not on a missing module or a broken helper

- Date: 2026-12-16
- Inspired by: ported with the harness from todz, where it was recorded in 2026-10 and 2026-11
- Revisited: 2026-12-16 - carried into this repository; still true

## Signal

The test plan says a test fails with X, the tester checks out the test commit, and the whole suite dies at import or on `Cannot find module`; the box cannot be ticked although the implementation is fine.

## Cause

Tests committed first import helpers and modules that the same task creates later; a shared test helper that imports a missing module takes every other suite with it. A red run that fails before the assertion proves nothing about the behaviour.

## Do

In the test commit, import only what already exists, or add the new module as a stub that throws `<name> is not implemented` so the named assertion is reached. Keep shared helpers free of imports from the task's new modules until the implementation commit. Check the failure line in the red run before committing.

## Anchor

`.agents/roles/developer.md`, `.claude/HARNESS.md` section 4
