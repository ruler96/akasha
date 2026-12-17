# A red-first claim cannot be verified after the fact when the test and the code share a commit

- Date: 2026-12-16
- Inspired by: ported with the harness from todz, where it was recorded in 2026-10 and 2026-11
- Revisited: 2026-12-16 - carried into this repository; still true

## Signal

The tester marks every "failing test first" box `BLOCKED`: `git log` shows one commit per task holding both the test and the implementation, and the only red evidence is a line in an implementer report that lived in scratch.

## Cause

The plan asked for a red run but let the implementer commit test and code together, so the proof disappeared with the workspace.

## Do

Commit the failing test on its own (`test(scope): ...`) before the implementation commit. The tester then proves red-first with `git show <test commit>` plus the next commit.

## Anchor

`.claude/HARNESS.md` section 4
