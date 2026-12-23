# Test plan

- [x] `lets an adapter be imported by its own unit test of the same basename`
- [x] `lets an adapter be imported by any contract test`
- [x] `flags an adapter imported by a test of another name`
- [x] `flags an adapter imported by its own unit test under a different adapter name`
- [x] `flags an adapter imported from a source file, even one named after it`
- [x] `flags an adapter imported from a file named like a contract test without the contract suffix`
- [x] `lets an adapter be imported by its own test of another kind, such as a live test`
- [x] `flags an adapter imported by a live test of another adapter name`
- [x] `keeps every allow-list entry tied to a violation that still exists` (the stale-entry check, with the stale entries removed)
