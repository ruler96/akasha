# A worktree directory vanishes while `verify` runs, and the gate fails with missing packages

- Date: 2026-12-21
- Inspired by: the handoff PR (#58) in worktree `akasha-track-s`: the unit gate reported `node_modules missing` and `No such module "vitest/worker"`, then every later command failed with "Unable to read current working directory"
- Revisited: 2026-12-21 - the cause is `gh pr merge --delete-branch` (see Cause); a fresh `verify` in a probe worktree passed

## Signal

`bash scripts/verify.sh all` fails in the `unit` gate with `Local package.json exists, but node_modules missing`, `spawn ENOENT` or `No such module "vitest/worker"`. The shell's working directory then no longer exists, and `git worktree list` no longer shows the worktree. Its branch is gone locally.

## Cause

The lead merged with `gh pr merge --squash --delete-branch` from the main checkout. gh 2.104 deletes the local branch too, and git refuses to keep a branch checked out in a worktree, so the worktree directory went with it. #58 merged at 2026-12-21T13:58:47Z, and the unit gate failed in that same minute. No repository script and no skill was involved. The superpowers `finishing-a-development-branch` skill also removes worktrees, but it did not run in this incident.

## Do

- Merge with `gh pr merge --squash` and no `--delete-branch`. Delete only the remote branch, and remove the worktree yourself when its PR is merged.
- Remove a worktree only after the last `verify` run of its branch has finished, and after the PR is merged.
- A gate that fails with a missing `node_modules` or a missing package is a sign that the directory moved; check `git worktree list` before debugging the code.

## Anchor

- `scripts/verify.sh` (no removal of worktrees)
- `gh pr merge --delete-branch` (gh 2.104 deletes the local branch, which removes the worktree that has it checked out)
- Timestamps: PR #58 merged 2026-12-21T13:58:47Z, verify failure in the same window
