# Plan

- [x] Add the two exceptions in `tools/architecture/src/rules.ts`.
- [x] Add red fixtures for the allowed and still-flagged cases.
- [x] Delete the three ratchet entries that became stale and lower the constant from 124 to 121.

| Step | What breaks | Signal | Back out |
| --- | --- | --- | --- |
| Exception too broad | A planted test importing an adapter passes | Red fixture `flags an adapter imported by a test of another name` fails | Tighten the basename check |
