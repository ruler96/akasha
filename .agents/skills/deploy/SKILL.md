---
name: deploy
description: Deploys akasha to production, the one way an agent deploys: the gate, migrations first, the Worker, the live checks and a rollback on failure. Stops at the first failure and leaves the previous version live. Run only when the owner has asked for a deploy.
argument-hint: [--invite <label>]
allowed-tools: Bash(pnpm:*), Bash(git:*), Bash(curl:*), Read
metadata:
  author: in-house
---

# Deploy

A deploy is public and touches the owner's Cloudflare account: the owner asks first. [Deploy](../../../docs/runbooks/deploy.md) holds every step, its expected result and its `If it fails` line; this skill orders it and never repeats it. The first setup of an account is [Self-host akasha with an agent](../../../docs/runbooks/self-host-with-an-agent.md).

## Steps

1. **Gate.** The pull request is merged with `ci-ok` green, `main` equals `origin/main` and `pnpm verify all` passes. Anything else stops here.
2. **Deploy.** Follow the runbook from its first step to its last, one command per call: note the live version, migrations first, then `pnpm --filter @akasha/server deploy:production`, then the live checks. A step whose expected result is not what it printed stops the skill at that step's `If it fails` line.
3. **Invite.** Only when `--invite <label>` is in `$ARGUMENTS`, follow the runbook's invite section and hand the link to the owner in the session.

## Rules

- The skill stops at the first failure: it pastes the failing command, its output and the runbook's `If it fails` line, and goes no further.
- A failed live check rolls back to the version noted in step 2 with `wrangler rollback`, then repeats the check. The skill never retries a deploy blindly.
- Never `wrangler deploy` without `--env production`, never `--var`, never a secret on a command line or in a file; secrets are the owner's, set with `wrangler secret put`.
- Invite links and tokens are never written to a file, a log or a commit.
- The report says what ran, what each check printed, the version id now live and the one to roll back to.
