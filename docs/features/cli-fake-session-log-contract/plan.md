# Plan

- [x] Give the fake the same identity fields as the real log.
- [x] Update the one caller in `session.test.ts`.
- [x] Add a test that `tail` returns the persisted line with `at`, `pid` and `command`.

| Step | What breaks | Signal | Back out |
| --- | --- | --- | --- |
| A caller omits `clock`, `pid` or `command` | Compile error | `tsc` in `tools/cli` | Pass the missing field |
