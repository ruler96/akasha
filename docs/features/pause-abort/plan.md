# Plan

- [x] Red tests for an abort during the pause and for an already aborted signal (they time out before the fix).
- [x] The adapter rejects with the abort reason.

| Step | What breaks | Signal | Back out |
| --- | --- | --- | --- |
| A caller treats a rejected pause as a failure | Retry loops that cancel a pause now surface an error | Deadline and verifier tests in `libs/core` | Catch the abort reason at the caller |
