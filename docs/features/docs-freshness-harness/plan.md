# Plan: Docs freshness harness

## File map

| Path | Owner | Purpose |
| ---- | ----- | ------- |
| `libs/core/src/external-processors.ts` | this change | processor enum and disclosures |
| `libs/core/test/external-processors.test.ts` | this change | disclosure pins |
| `tools/docs-check/**` | this change | renderers, markers, checks, generator, tests |
| `scripts/verify.sh`, `scripts/verify.test.sh`, `package.json` | this change | `docs` gate and scripts |
| `.github/workflows/verify.yml`, `.github/workflows/docs-audit.yml`, `.github/pull_request_template.md` | this change | CI step, audit workflow, PR checklist |
| `.agents/skills/docs-sweep/SKILL.md` | this change | the agent step |
| `docs/adr/0022-*`, `docs/learnings/2026-12-18-*`, `docs/features/docs-freshness-harness/*` | this change | records of the decision and the feature |
| README, `docs/*`, runbooks, ADRs, package READMEs | the docs audit | every stale claim fixed against the code |

## Sequencing

1. Red: the docs-check tests and the processor tests, committed while the docs still hold the stale claims.
2. Green: the generated blocks, the link and ADR fixes, the audit corrections.
3. Wiring: the `docs` gate, the CI step, the skill, the template, the audit workflow.

## Steps

- [ ] Write `libs/core/src/external-processors.ts` and its test (red first, then green).
- [ ] Write `tools/docs-check` renderers, markers, checks and tests (red first).
- [ ] Commit the red state; prove it fails on the named assertions.
- [ ] Insert the generated blocks and fix each failing check in the docs.
- [ ] Wire the `docs` gate into `scripts/verify.sh` and its test, and the CI step.
- [ ] Extend `docs-sweep`, the PR template and HARNESS.md.
- [ ] Add `docs-audit.yml`, dispatch only.
- [ ] Mutation proof for every check; restore each mutation.
- [ ] `bash scripts/verify.sh` green; open the pull request; wait for `ci-ok`.

## Failure modes

| Step | What breaks | Signal | Back out |
| ---- | ----------- | ------ | -------- |
| Generator | rewrites prose | a diff outside a marker pair | `git checkout` the file, fix the marker |
| Link check | placeholder links fail | `docs:check` lists `NNNN` targets | keep the placeholder marker skip, do not rewrite the template |
| Gate | slows every verify | verify runtime rises by more than the test run | the check runs only the `docs-check` tests, nothing else |
| Audit workflow | runs unintended | a run without owner approval | keep `workflow_dispatch` off the repository until approved |

## Z. Prove and ship

Run `bash scripts/verify.sh` and `bash scripts/verify.test.sh`; run each mutation in `test-plan.md`; open the pull request with the Docs sweep table and the claim-change table.
