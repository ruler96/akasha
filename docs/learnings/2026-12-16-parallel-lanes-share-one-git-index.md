# A commit from one lane sweeps in files another lane staged in the same worktree

- Date: 2026-12-16
- Inspired by: ported with the harness from todz, where it was recorded in 2026-10 and 2026-11
- Revisited: 2026-12-16 - carried into this repository; still true

## Signal

`git show --stat` of a commit lists a file outside the author's ownership group, and the other lane's next commit is missing a change it made.

## Cause

Parallel developer sub-agents that share one checkout share one git index; `git add <files>` by one lane and `git commit` by another interleave.

## Do

Stage and commit in one shell command (`git add <files> && git commit ...`), then check `git show --stat HEAD` lists only the lane's paths; report foreign files instead of amending. For long parallel work use one worktree per lane.

## Anchor

`.agents/roles/developer.md`, `.claude/HARNESS.md` Parallel lanes
