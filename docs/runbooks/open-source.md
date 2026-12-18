# Open source

Check the whole history of the repository before it becomes public, then turn on the protections that only a public repository allows. Every step is read-only until the owner's flip, and each result goes in the run log at the end.

Every command runs from the repository root, one command per call. Steps 1 to 6 are the pre-flight an agent may run. Anything sensitive found stops the flip: record its kind and its commits in the run log, never its value, and leave history alone, because rewriting it is the owner's call. Take `<commit>` as `git rev-parse --short origin/main`.

1. **Scan every commit of every ref for secrets.**

   ```bash
   gitleaks git --log-opts="--all" --redact --no-banner .
   ```

   Expected: `no leaks found` and exit 0, over every commit reachable from any branch or tag, not only `HEAD`.
   If it fails: a finding is printed redacted; record its rule and its commit, never the value, stop, and tell the owner. A secret that was ever pushed is treated as leaked: revoke it first, then decide about the history.

2. **List the commit author and committer addresses.**

   ```bash
   git log --all --format='%ae %ce' | sort -u
   ```

   Expected: only addresses the owner is willing to publish, and `noreply@github.com` as committer of commits GitHub merged.
   If it fails: any other address is a person who is not the owner; ask the owner before the flip. For future commits, set `git config user.email` to the GitHub noreply address.

3. **Grep every commit for tokens, private keys, private addresses and personal data.**

   ```bash
   git log --all -p > <scratch>/history.txt
   grep -cE 'gh[opsu]_[A-Za-z0-9]{30,}|sk-ant-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|xox[bp]-[0-9A-Za-z-]{20,}|AIza[0-9A-Za-z_-]{30,}|cfut_[A-Za-z0-9]{20,}' <scratch>/history.txt
   grep -cE 'BEGIN [A-Z ]*PRIVATE KEY' <scratch>/history.txt
   grep -oE '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}' <scratch>/history.txt | sort | uniq -c | sort -rn
   grep -n '/Users/' <scratch>/history.txt
   ```

   Expected: `0` and `0` for the tokens and the keys; addresses only `noreply`, test fixtures on `example.*` and the owner's address in commit headers; no home-folder path.
   If it fails: record the kind and the commits of any other match, never the value, and stop. Real memory content from a person's sessions must never be in the history: the benchmark corpus is synthetic only.

4. **Look for a committed dotenv file or dev variables file.**

   ```bash
   git log --all --diff-filter=A --name-only --format= | grep -E '(^|/)[.]env|[.]dev[.]vars' | sort -u
   ```

   Expected: only `.env.example`.
   If it fails: record the path and its commit and stop; its contents are treated as leaked.

5. **Check the Worker's identifiers in the tree.**

   ```bash
   git grep -nE 'account_id|database_id' HEAD -- '*.jsonc' '*.toml'
   ```

   Expected: only public identifiers (an account or database id names a resource without opening it) and no secret.
   If it fails: a value that looks like a secret or a token is a finding: stop.

6. **Audit the dependencies.**

   ```bash
   pnpm audit --prod --audit-level high
   ```

   Expected: `No known vulnerabilities found`, exit 0.
   If it fails: a high advisory is fixed or pinned before the flip; the fix goes through the normal gate.

7. **Flip the visibility.** The owner makes the repository public with `gh repo edit dhyegocalota/akasha --visibility public --accept-visibility-change-consequences`.
   Expected: `gh repo view dhyegocalota/akasha --json visibility` prints `PUBLIC`.
   If it fails: a plan that refuses the change stops here; tell the owner.

8. **Turn on private vulnerability reporting.**
   Expected: the Security tab shows **Report a vulnerability**, and `https://github.com/dhyegocalota/akasha/security/advisories/new` opens the private form that `.github/ISSUE_TEMPLATE/config.yml` links.
   If it fails: the setting is under Settings, Code security; repeat step 7 first.

9. **Turn on secret scanning with push protection and Dependabot alerts.** Alerts only: `.github/dependabot.yml` stays absent.
   Expected: Settings, Code security shows all three enabled and no open alert, or alerts that are triaged.
   If it fails: both need a public repository; repeat step 7.

10. **Turn on branch protection on `main`.** A pull request is required, the `ci-ok` check is required and force pushes are refused.
    Expected: a direct push to `main` is refused; a pull request cannot merge before `ci-ok` passes.
    If it fails: the rule is under Settings, Branches; a check that has never run on the branch is not listed until it runs once, so dispatch it by hand (`gh workflow run verify.yml --ref <branch>`).

11. **Read the public repository as a stranger.** Open the repository and the README without signing in.
    Expected: the license reads AGPL-3.0, Contributing, the security policy and the code of conduct open, and the issue chooser offers the bug report, the feature request and the security link.
    If it fails: a link that does not resolve is fixed in a `docs` pull request.

## Run log

| Date | Commit | Step | Actual result |
| ---- | ------ | ---- | ------------- |
