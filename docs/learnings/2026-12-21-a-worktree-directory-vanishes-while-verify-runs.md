# A worktree directory vanishes while `verify` runs, and the gate fails with missing packages

- Date: 2026-12-21
- Inspired by: the handoff PR (#58) in worktree `akasha-track-s`: the unit gate reported `node_modules missing` and `No such module "vitest/worker"`, then every later command failed with "Unable to read current working directory"
- Revisited: 2026-12-21 - the cause is outside the repo (see Cause); a fresh `verify` in a probe worktree passed

## Signal

`bash scripts/verify.sh all` fails in the `unit` gate with `Local package.json exists, but node_modules missing`, `spawn ENOENT` or `No such module "vitest/worker"`. The shell's working directory then no longer exists, and `git worktree list` no longer shows the worktree. Its branch is gone locally.

## Cause

The repository does not delete worktrees: `scripts/verify.sh`, the test scripts and the test code only remove directories they create under `tmpdir()` or the scratch directory. A search of the repo for `worktree remove`, `worktree prune` and `git clean` finds only the superpowers skill `finishing-a-development-branch`, which removes the worktree after a merge (`git worktree remove`, then `git worktree prune`). The incident matched that: the merge of #58 happened at 13:58Z, and the unit gate failed in the same minute while the worktree was being removed. This is the best explanation, not a proven one.

## Do

- Remove a worktree only after the last `verify` run of its branch has finished, and after the PR is merged.
- After a merge, check that the worktree is still present before the next gate run in it.
- A gate that fails with a missing `node_modules` or a missing package is a sign that the directory moved; check `git worktree list` before debugging the code.

## Anchor

- `scripts/verify.sh` (no removal of worktrees)
- The superpowers `finishing-a-development-branch` skill, step that runs `git worktree remove`
- Timestamps: PR #58 merged 2026-12-21T13:58:47Z, verify failure in the same window
