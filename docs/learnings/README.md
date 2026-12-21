# Learnings

Dated traps that cost time. Each one is stated as the symptom you will see again, with the cause, the move that avoids it, and anchors in code, tests or commits.

Format: `.claude/HARNESS.md` section 8. Write them with the `learning` skill.

## Promotion

A learning that recurs is promoted in the same change that taught it again: a fact about the system to `.claude/rules/`, a process to `.claude/HARNESS.md`, a mechanical check to a hook, a repeatable procedure to a skill. Keep the learning and link to where it went.

Every learning touched by a change gets a `Revisited` line appended.

## Index

One section per area, rows in date order.

### runtime

| Date       | Title                                                                                           | File                                                                                                                               | Last revisited |
| ---------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| 2026-12-16 | A Durable Object fails its first call with SQLITE_AUTH when its schema is versioned by a PRAGMA | [2026-12-16-durable-object-sqlite-refuses-pragma-user-version.md](2026-12-16-durable-object-sqlite-refuses-pragma-user-version.md) | 2026-12-16     |
| 2026-12-16 | Durable Object SQLite fails a six-term UNION with "too many terms in compound SELECT" | [2026-12-16-durable-object-sqlite-limits-a-compound-select-to-five-terms.md](2026-12-16-durable-object-sqlite-limits-a-compound-select-to-five-terms.md) | 2026-12-16 |
| 2026-12-17 | A stub passed over Durable Object RPC is disposed when the call returns, so a streamed response outlives it | [2026-12-17-a-stub-passed-over-durable-object-rpc-is-disposed-when-the-call-returns.md](2026-12-17-a-stub-passed-over-durable-object-rpc-is-disposed-when-the-call-returns.md) | 2026-12-17 |
| 2026-12-18 | Durable Object storage.deleteAll keeps a scheduled alarm, and the instance keeps running with no schema | [2026-12-18-durable-object-delete-all-keeps-the-alarm-and-drops-the-schema.md](2026-12-18-durable-object-delete-all-keeps-the-alarm-and-drops-the-schema.md) | 2026-12-18 |
| 2026-12-18 | A cut vision answer and a provider internal error were classified wrong: the first retried the same call, the second was not transient | [2026-12-18-a-cut-vision-answer-and-a-provider-internal-error-were-classified-wrong.md](2026-12-18-a-cut-vision-answer-and-a-provider-internal-error-were-classified-wrong.md) | 2026-12-18 |

### testing

| Date       | Title                                                                                           | File                                                                                                                                                         | Last revisited |
| ---------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------- |
| 2026-12-16 | A red-first commit must fail on the named assertion, not on a missing module or a broken helper | [2026-12-16-a-red-first-commit-must-fail-on-the-named-assertion.md](2026-12-16-a-red-first-commit-must-fail-on-the-named-assertion.md)                       | 2026-12-16     |
| 2026-12-16 | A red-first claim cannot be verified after the fact when the test and the code share a commit   | [2026-12-16-commit-the-failing-test-first.md](2026-12-16-commit-the-failing-test-first.md)                                                                   | 2026-12-16     |
| 2026-12-16 | A test that catches an error thrown across Durable Object RPC still fails the whole Vitest run  | [2026-12-16-an-error-thrown-across-durable-object-rpc-fails-the-vitest-run.md](2026-12-16-an-error-thrown-across-durable-object-rpc-fails-the-vitest-run.md) | 2026-12-16     |

### tooling

| Date       | Title                                                                           | File                                                                                                 | Last revisited |
| ---------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | -------------- |
| 2026-12-16 | A commit from one lane sweeps in files another lane staged in the same worktree | [2026-12-16-parallel-lanes-share-one-git-index.md](2026-12-16-parallel-lanes-share-one-git-index.md) | 2026-12-16     |
| 2026-12-18 | An empty generated block passes the staleness check, because its pattern needed a line of body | [2026-12-18-an-empty-generated-block-passes-the-staleness-check.md](2026-12-18-an-empty-generated-block-passes-the-staleness-check.md) | 2026-12-18 |
| 2026-12-21 | A worktree directory vanishes while `verify` runs, and the gate fails with missing packages | [2026-12-21-a-worktree-directory-vanishes-while-verify-runs.md](2026-12-21-a-worktree-directory-vanishes-while-verify-runs.md) | 2026-12-21 |
