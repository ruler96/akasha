# Deploy

Routine deploys of the akasha Worker to production, and the invites that let people in. A person or the lead runs it after [Self-host akasha with an agent](self-host-with-an-agent.md) has set the account up once. Every command runs from the repository root, one command per call; `wrangler` is `pnpm --filter @akasha/server exec wrangler`. Every remote command names `--env production`, and no step passes `--var` or sets a secret on a command line.

1. **Check the gate.** Confirm the pull request is merged and its `ci-ok` check is green, then update `main` and prove it:

   ```bash
   git switch main
   git pull --ff-only origin main
   git status --porcelain
   git rev-parse --short HEAD
   pnpm verify all
   ```

   Expected: the status prints nothing, the hash is the merge commit, and the gate passes on it.
   If it fails: a dirty tree, another branch or a commit that is not on `origin/main` means this is not the reviewed build; stop. A red gate goes back to the feature, never to `--no-verify`.

2. **Check who you are.** Run `wrangler whoami`. A stale wrangler OAuth login on the machine can name the wrong account: set `XDG_CONFIG_HOME` to an isolated, empty directory (for example `XDG_CONFIG_HOME=<scratch>/wrangler-config`, created empty) on every wrangler command of this runbook, with `CLOUDFLARE_API_TOKEN` in the environment, so only the owner's token is used.
   Expected: it lists the owner's account and no other, and no login of another account is read.
   If it fails: output that names an account that is not the owner's means the isolated directory was not applied to that call; run it again with `XDG_CONFIG_HOME` set. Without a token, a login is the owner's; ask them to run `! pnpm --filter @akasha/server exec wrangler login`. A second account in the list means the token is wider than it should be; stop and ask which one.

3. **Note the live version.** Run `wrangler deployments list --env production`.
   Expected: the newest line is the version serving traffic; write its id down, it is the rollback target.
   If it fails: an authentication error is step 2; a Worker-not-found error means the first deploy never ran, so follow the self-host runbook.

4. **Apply the migrations first.** Run `pnpm --filter @akasha/server migrate:remote`. Migrations run before the code so the new Worker never sees an old schema; write them so the old Worker still works against the new schema.
   Expected: it lists only the new migrations as applied, or says there is nothing to apply.
   If it fails: a failed migration leaves the database as it was and the Worker unchanged; stop and fix the migration in a pull request. Never edit an applied migration file.

5. **Deploy.** Run `pnpm --filter @akasha/server deploy:production`. It builds the media container service first, then wrangler builds and pushes the container image, which needs the Workers Paid plan, Docker with buildx running and a token that can edit Containers. The script carries `--env production`; a bare `wrangler deploy` would publish the local `akasha-local` Worker.
   Expected: the output lists the bindings, the container image and the custom domain and ends with a Current Version ID; write it in the report.
   If it fails: an error naming a binding or an id means `wrangler.toml` drifted from the account; compare it with `wrangler d1 list` and `wrangler kv namespace list`. A Docker or buildx error means Docker is not running or is too old; a Containers permission error means the token lacks it. Nothing is half-deployed: the previous version keeps serving.

6. **Check the live server.** Take `<origin>` from `PUBLIC_ORIGIN` under `[env.production.vars]`:

   ```bash
   curl -sS -o /dev/null -w "%{http_code}\n" <origin>/.well-known/oauth-authorization-server
   curl -sS -i -X POST <origin>/mcp
   ```

   Expected: the first prints `200`; the second answers `401` with a `WWW-Authenticate` header.
   A live Durable Object can keep serving the previous version's code for a few minutes after a deploy, until it is evicted. So a check of a new field (a new key in a tool result) can show the old shape right after the deploy: repeat the check until the field appears, and only then call the deploy verified. Do not roll back on an old shape that is still within those minutes.
   If it fails: any other answer means the new version is bad; go to step 7 at once, then read `wrangler tail --env production`.

7. **Roll back when a check fails.** Run `wrangler rollback <version id> --env production` with the id from step 3, then repeat step 6.
   Expected: the output says the version is serving again and the checks answer as before. A rollback changes only the Worker code; migrations stay applied, which is why step 4 keeps them backward compatible.
   If it fails: without an id, `wrangler rollback --env production` returns to the previous version. If a migration is the cause, stop and tell the owner: restoring data is `wrangler d1 time-travel restore`, which the owner decides.

## Create an invite

1. Run `pnpm --filter @akasha/server invite -- --label "<name>" --remote`.
   Expected: one line `<origin>/invite/<token>`; `curl -sS -I <origin>/invite/<token>` answers `200`. The link works once and expires in 7 days; the token is printed once and only its SHA-256 is stored.
   If it fails: `--label is required` is a missing label. A database error means the migrations of step 4 were not applied. Send the link over a channel you trust, never in a log or a commit.

## Re-enroll an owner (a new or lost passkey)

1. Find the owner id: `wrangler d1 execute DIRECTORY --remote --env production --command "SELECT id, display_name FROM owners"`.
   Expected: one row per owner.
   If it fails: an authentication error is step 2.
2. Run `pnpm --filter @akasha/server invite -- --label "<name> re-enroll" --owner <ownerId> --remote`.
   Expected: a link that adds a passkey to that owner and creates no new owner; it expires in 15 minutes.
   If it fails: `--owner must be an owner id (uuid)` is a malformed id; use the one from step 1. An expired link needs a new invite.

## Suspend an owner

1. Run `wrangler d1 execute DIRECTORY --remote --env production --command "UPDATE owners SET suspended_at = datetime('now') WHERE id = '<ownerId>'"`.
   Expected: the command reports one changed row. Every token of that owner is refused on its next call, and sign-in is refused.
   If it fails: zero changed rows means the id is wrong; list the owners as in the re-enroll steps above.

## Delete an owner

Only for an owner who asked to be removed. Deleting does not erase copies Cloudflare keeps under its own backup retention for Durable Objects, R2 and D1, and it does not abort multipart uploads that were started and never completed (R2 does not list them); tell the owner that before the run. The decision is [ADR 0023](../adr/0023-owner-deletion-is-an-operator-action-on-a-suspended-owner.md).

1. Suspend the owner as in [Suspend an owner](#suspend-an-owner).
   Expected: the owner's `suspended_at` is set.
   If it fails: see that section.
   Wait at least five minutes after suspending, so requests admitted before the suspension have finished, before step 5.
2. Set the operator secret once per deployment: `wrangler secret put OPERATOR_TOKEN --env production`, and type the value yourself. Keep it out of files, logs and commits.
   Expected: `Success! Uploaded secret OPERATOR_TOKEN`.
   If it fails: the route answers 404 to everything until the secret exists; run the command again with Cloudflare access.
3. Export the same value in your shell only: `export AKASHA_OPERATOR_TOKEN=<value>`. Expected: `echo ${#AKASHA_OPERATOR_TOKEN}` prints a number above zero.
4. Dry run: `pnpm --filter @akasha/server delete:owner -- --owner <ownerId> --confirm "<display name>" --dry-run --remote`. Expected: JSON with `"mode": "plan"` and the counts of every store; the owner is still in D1.
   If it fails: `owner_not_suspended` is step 1; `confirmation_mismatch` means the name is not exactly `SELECT display_name FROM owners WHERE id = '<ownerId>'`; `Unauthorized` means the token is not the secret of step 2; `owner_not_found` means the id is wrong.
5. Delete: the same command without `--dry-run`. Expected: JSON with `"mode": "delete"` and the same counts.
   If it fails: run the same command again. It resumes: the owner row is the last thing removed, so a run that stopped earlier leaves the owner findable.
6. Check the run finished: the same command again. Expected: `owner_not_found`. Then `wrangler kv key list --binding OAUTH_KV --remote --env production --prefix "grant:<ownerId>:"` and the same with `--prefix "token:<ownerId>:"` each return `[]`, and `wrangler d1 execute DIRECTORY --remote --env production --command "SELECT COUNT(*) AS runs FROM owner_deletions WHERE owner_id = '<ownerId>' AND finished_at IS NOT NULL"` returns at least `1`.
   If it fails: a key left after the owner row is inert, because every call needs the owner row, and it expires on its own TTL. Note the key and delete it with `wrangler kv key delete --binding OAUTH_KV --remote --env production "<key>"`.
7. Clear the shell: `unset AKASHA_OPERATOR_TOKEN`.

## Move the media container to the Durable Object scheduling policy

The media container runs on its own Container application. [ADR 0024](../adr/0024-media-container-moves-to-the-durable-object-scheduling-policy.md) moves it to a replacement application; the deploy is the cut-over, and there is no data to copy.

1. Deploy as in the deploy steps above. The `MEDIA_PREPARER` binding now points to `MediaPreparationDurableContainer`.
   Expected: the output has no `DEPRECATED: Legacy container scheduling` warning, and the container lists `MediaPreparationDurableContainer` with the `durable_object` policy.
   If it fails: a deploy error naming the container application means the replacement name clashes; run `wrangler containers list` and remove only a stale replacement. Nothing is half-deployed: the previous version keeps serving.
2. Check one preparation: upload a video from a client, then wait for `extraction_status` to report the original rendered. A preparation that was in flight during the deploy finishes after one retry.
   Expected: the original reaches `rendered` in a few minutes.
   If it fails: a preparation stuck `running` means the replacement container cannot start; read the Worker logs for `Media preparation container` and the instance size.
3. Later, in a separate change, delete the old application: find the application of class `MediaPreparationContainer` with `wrangler containers list --env production`, then run `wrangler containers delete <id>`.
   Expected: the command deletes the application and its instances. Instances also stop by themselves after 15 minutes without requests.
   If it fails: rerun the command. The application is no longer in the configuration, so no deploy recreates it.
4. In the same separate change, delete the old class: remove the `MediaPreparationContainer` export from `apps/server/src/adapters/durable-media-preparation-container.ts` and its export in `index.ts`, and add a migration `tag = "v4"` with `deleted_classes = ["MediaPreparationContainer"]` to every copy of the migrations in `wrangler.toml` (top level and `env.production`), `wrangler.test.toml` and `e2e/wrangler.toml`.
   Expected: the drift guard test passes and the deploy shows no warning.
   If it fails: a deploy that says the class is still in use means step 3 is not done; delete the application first.

