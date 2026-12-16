---
name: open-pr
description: Ship gate — verify, test plan evidence, reviewer and security verdicts, learnings and docs sweep — then Conventional Commit, push and gh pr create. Stops at the first gate that fails.
argument-hint: <feature-slug> [--draft]
allowed-tools: Bash(git:*), Bash(gh:*), Bash(pnpm:*), Bash(ls:*), Bash(cat:*), Read, Edit, Agent
---

Feature slug: first token of `$ARGUMENTS`. The folder `docs/features/<slug>/` must exist with `spec.md`, `plan.md`, `test-plan.md` and `tester-briefing.md`, or with `spec.md` alone when it says `**Lane:** docs`; otherwise stop and say which is missing.

## Pre-flight

- Current branch is `feat/`, `fix/`, `docs/` or `chore/`; never `main`. Create one if needed.
- `spec.md` says `Owner approval: approved <date>`. Not approved → stop.
- Run `pnpm verify --plan` and keep its `class:` line. A spec that says `**Lane:** docs` with a class other than `docs` → stop: the change left the docs lane (HARNESS §1).
- Detect mode: an open PR for this branch (`gh pr view --json number,url`) means **update**, otherwise **create**.
- Set the status to `In review` in `spec.md` and in the folder's row of `docs/features/README.md`; a folder without a row gets one (HARNESS §7 → Status).

## Gates, in order, stop at the first failure

1. **Verify.** Run `/verify`. Any failure → stop.
2. **Test plan.** Docs lane → skip. Otherwise every box in `test-plan.md` is ticked with ` — evidence: ` or marked `BLOCKED: <why>`. Any bare `- [ ]` → stop and name them. Class `product`: the ticks must have been written by the `tester` sub-agent; if the plan was ticked by whoever built it, stop and dispatch the tester. Class `tooling` (and a behaviour-preserving refactor): the lead ticks with the gate output as evidence and the reviewer refutes them.
3. **Review.** Dispatch the `reviewer` sub-agent on `git diff origin/main...HEAD` with the feature folder as context; on the mid model in the docs lane. Verdict `NO` → fix the findings through the plan and rerun from gate 1. `WITH RESERVATIONS` → list them to the owner and wait for an explicit go. `YES` → continue. Keep the reviewer's `Blast radius` and `Merge sensitivity` lines for the PR body.
3b. **Security review.** Docs lane (the spec says `**Lane:** docs` and the class is `docs`) → write `Security verdict: NOT APPLICABLE — docs lane: <the paths checked>` yourself. Otherwise dispatch the `security-reviewer` sub-agent on `git diff origin/main...HEAD` with `spec.md` as context. `FINDINGS` with any `CRITICAL` or `IMPORTANT` → fix through the plan and rerun from gate 1. `MINOR` only → list them to the owner and continue. Keep the verdict line for the PR body.
4. **Data flow.** The PR body's `## Data flow` section carries one Mermaid diagram per data-flow change, or "No data-flow change"; never left as the template.
5. **Learnings and docs sweep.** Ask: did anything take more than fifteen minutes to diagnose, contradict a doc, or surprise a hook? Record with the `learning` skill, and revisit every learning whose Anchor paths appear in the diff (append the `Revisited` line). Then run `/docs-sweep` and paste its `## Docs sweep` table into the PR body. No table, or an affected surface neither updated nor assigned to a named branch or PR → stop. "Nothing learned" and a `no` row with its reason are valid answers stated in the PR body.
6. **ADRs.** Any decision with alternatives made during this work has an ADR with status set. A change to authentication, isolation or storage without an ADR → stop and write it.
7. **Merge sensitivity.** `LOW` → the body states the verdict and its reason, and drops the Blast radius and Human checklist sections. `MEDIUM` or `HIGH` → the body carries the reviewer's blast radius verbatim and ends with a Human checklist: the hand checks a person runs before merging, one box each, concrete (open X as Y, expect Z; run the rollback once), every box left empty.

## Commit and PR

- Stage files by name (`git add <paths>`); never `-A`, `.` or `--all`. Never `--no-verify`.
- Conventional Commit, en-US: `type(scope): summary`, body explains why, ends with the attribution line the agent harness requires.
- Push with `-u` on first push.
- Body from `.github/pull_request_template.md`, every section filled: Summary, Decisions (ADR links), Data flow, Test plan summary with link, Review verdict and fixed findings, Security verdict and fixed findings, Learnings, Docs sweep, Not changing, Merge sensitivity, Blast radius and Human checklist when sensitive, Checklist ticked honestly. The Human checklist is always the last section. The docs lane drops Test plan.
- Create: `gh pr create --base main --title "<type>(<scope>): <summary>" --body-file <file>` (`--draft` when asked). Update: `gh api repos/{owner}/{repo}/pulls/<n> -X PATCH --field body=@<file>`.
- Reply with the PR URL and the gate summary (verify class and gates, test plan N/N, reviewer verdict, security verdict, learnings).

## Merge

The hosted `verify` run is the merge gate (HARNESS §7). When the owner asks for the merge:

1. Write `Shipped <today>` in `spec.md` and `Shipped <today> ([PR #<n>](<repository url>/pull/<n>))` in the folder's row of `docs/features/README.md`, and commit `docs(<slug>): shipped on <today>` on the branch when either line changed; never in a follow-up PR. Then `git fetch origin`, merge `origin/main` into the branch (never rebase) and run `/verify`.
2. Push, wait for `ci-ok` on the head with `gh run watch <id> --exit-status`, confirm `git merge-base --is-ancestor origin/main HEAD` after a fresh fetch, and merge the way the owner asked (`gh pr merge <n> --merge`). Red → back to Build. A head with no run after a minute: `gh workflow run verify.yml --ref <branch>`, never an empty commit.

All PR text in English. Review findings never go to GitHub; only the verdict summary does.
