# Self-host akasha with an agent

A coding agent follows these steps to run an akasha server on its owner's Cloudflare account, and stops only to ask for a login, a payment, a secret or the choice of a domain. The agent never deploys anywhere but that account. Every command runs from the repository root, one command per call, and every database command names `--remote` and `--env production`. The names and bindings are in [configuration](../architecture.md#configuration) and the trust boundaries in [architecture](../architecture.md).

`wrangler` is `pnpm --filter @akasha/server exec wrangler` below. `<account id>`, `<zone id>`, `<hostname>` (for example `brain.example.com`), `<database id>` and `<namespace id>` are values the earlier steps print.

1. **Check the machine.** If you already ran [Set up akasha for development](set-up-for-development.md), skip to step 3. Otherwise run `bash .agents/hooks/doctor.sh` inside a clone of the repository; with no clone, follow that runbook through its install step.
   Expected: the doctor ends with `doctor: 0 missing required`, and `gitleaks` reads `ok`.
   If it fails: run the `fix:` command on each missing line after asking the owner, then run the doctor again.

2. **Install and prove the code before changing anything.** Run `pnpm install --frozen-lockfile`, then `pnpm verify all`.
   Expected: the gate exits 0 with every gate green. Run it now: after step 6 some tests pin the original hostname and fail until they are updated.
   If it fails: the output names the gate; fix the machine, never skip a gate.

3. **Sign in to Cloudflare.** Run `wrangler whoami`.
   Expected: it prints the account's name and its 32-character id.
   If it fails: `You are not authenticated` is a login. Stop and ask the owner to run `! pnpm --filter @akasha/server exec wrangler login` in the session and to say when the browser step is done, then repeat this step. With an API token in the environment (`CLOUDFLARE_API_TOKEN`) no login prompt appears and `whoami` prints the account the token belongs to; continue. More than one account listed, or more than one token available: stop and ask which one, and use only that one.

4. **Pick the hostname.** akasha lives on one hostname, a subdomain of a zone of the account from step 3. List the zones with `curl -sS -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" https://api.cloudflare.com/client/v4/zones`, then check the candidate with `curl -sS -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" "https://api.cloudflare.com/client/v4/zones/<zone id>/dns_records?name=<hostname>"`, reading `result` for a record of type A, AAAA or CNAME.
   Expected: one hostname, chosen by the owner or taken from the account's only zone, with no A, AAAA or CNAME record on it. The route is a Workers custom domain, so Cloudflare creates the record itself.
   If it fails: with several zones and no choice made, stop and ask the owner which zone and which subdomain. A zone that is not on Cloudflare is not ready; stop and say so. An existing record on the hostname means something else answers there; ask for another subdomain, never delete the record.

5. **Point the production environment at it.** In `apps/server/wrangler.toml`, under `[env.production]`, replace the `routes` pattern and `[env.production.vars]` `PUBLIC_ORIGIN` with `<hostname>` and `https://<hostname>`. Leave `JEV_LANGUAGE` and `TRUSTED_REDIRECT_URIS` as they are unless the owner asks for `en` or for another trusted app redirect URI. Change nothing under the default (local) environment.
   Expected: `grep -n "akasha.dhyegocalota.com.br" apps/server/wrangler.toml docs/architecture.md` prints only documentation lines you update to the same hostname, and `wrangler.toml` prints none. The passkey relying party id is the hostname of `PUBLIC_ORIGIN`, so a wrong value here makes every passkey fail.
   If it fails: a line still naming the old hostname is a route or an origin left to rename. Never pass `--var` to a deploy and never set a variable in the dashboard.

6. **Create the directory database.** Run `wrangler d1 create akasha-directory`, then put the printed `database_id` in `[[env.production.d1_databases]]`.
   Expected: the command prints a UUID and `database_id` holds it in place of the previous owner's id.
   If it fails: a name already taken means the database exists on the account; read its id with `wrangler d1 list` and use it. An error that names a plan or a billing limit is a payment: stop and ask the owner to upgrade the account to Workers Paid, then repeat.

7. **Create the OAuth namespace and the media bucket.** Run `wrangler kv namespace create OAUTH_KV --env production`, then put the printed id in `[[env.production.kv_namespaces]]`. Then run `wrangler r2 bucket create akasha-media`; the bucket name is already in `[[env.production.r2_buckets]]`.
   Expected: the first command prints a 32-character id that replaces the previous owner's id in that block, and the second says the bucket was created.
   If it fails: a title already taken means the namespace exists; read its id with `wrangler kv namespace list` and use it. A bucket that already exists on the account is reused as it is. An error that asks to enable R2 is a payment: stop and ask the owner.

8. **Choose the rate-limit namespace ids.** The five `[[env.production.ratelimits]]` blocks (`INVITE_LIMITER`, `AUTHORIZE_LIMITER`, `REGISTER_LIMITER`, `TOKEN_LIMITER`, `MCP_LIMITER`) carry a `namespace_id` that is a positive integer you pick, not one Cloudflare creates. Counters are shared by every Worker of the account that uses the same id, so another project's limiter on `7301` would eat this one's budget. Replace the five ids with five unused integers unlikely to clash, for example `<five digits>1` to `<five digits>5` from a random five-digit prefix, in the production blocks only.
   Expected: the five production ids are distinct, differ from the local `1001` to `1005`, and the limits (`limit`, `period`) are unchanged.
   If it fails: `grep -rn "namespace_id" apps/server/wrangler.toml` shows the ten values; a duplicate in production, or a production id left at its previous value, is a block missed. If other Workers of the account declare rate limits, ask the owner for their ids and avoid them.

9. **Apply the remote migrations.** Run `pnpm --filter @akasha/server migrate:remote`. The script `migrate` is local only; never use it here.
   Expected: it lists `0001_directory.sql` and `0002_connection_boxes.sql` as applied, and a second run says there is nothing to apply.
   If it fails: `no such binding` or a database-not-found error means step 6 or 5 left a wrong id; compare `database_id` with `wrangler d1 list`. An authentication error is step 3.

10. **Set the Jev verifier key (optional, the owner's).** Without it every memory carries the `verifier_unavailable` divergence and nothing else is lost. To enable it, stop and ask the owner to run `! pnpm --filter @akasha/server exec wrangler secret put TYPESAFE_API_KEY --env production` themselves, so the key never passes through the conversation. The Worker must exist first, so if step 11 has not run, do this after it.
    Expected: wrangler answers `Success! Uploaded secret TYPESAFE_API_KEY`.
    If it fails: a message that the Worker does not exist yet means deploy first (step 11) and repeat. Never put the key in `wrangler.toml`, a file, a `--var` or a command line.

11. **Deploy.** Run `pnpm --filter @akasha/server deploy:production`. It builds the media container service, then builds and pushes the container image, which needs the Workers Paid plan, Docker with buildx running on this machine and an API token (or login) with permission to edit Containers. Never run a bare `wrangler deploy`: without `--env production` it publishes the local `akasha-local` Worker.
    Expected: the output lists the bindings (`DIRECTORY`, `OAUTH_KV`, `MEDIA`, `AI`, `BRAIN`, `MEDIA_PREPARER`, the five limiters), the `MediaPreparationContainer` image, the custom domain `<hostname>` and ends with a Current Version ID.
    If it fails: a message that names Workers Paid or a binding is a payment; stop and ask the owner to upgrade, then repeat. A Docker error means Docker or buildx is not running or is too old (ADR 0018); a Containers permission error means the token lacks that permission; ask the owner. A custom domain that conflicts with an existing DNS record means step 4 was wrong; ask the owner to remove that record. A `no such namespace`, `database not found` or missing bucket error is an id or a resource from steps 6 to 8.

12. **Check the live server.** Run the three checks:

    ```bash
    curl -sS -o /dev/null -w "%{http_code}\n" https://<hostname>/.well-known/oauth-authorization-server
    curl -sS -i -X POST https://<hostname>/mcp
    curl -sS -o /dev/null -w "%{http_code}\n" https://<hostname>/.well-known/oauth-protected-resource
    ```

    Expected: the first prints `200` and the third prints `200`; the second answers `401` with a `WWW-Authenticate` header that names the resource metadata.
    If it fails: a certificate error right after the deploy settles within minutes, so repeat. A `404` on `/mcp` or a `5xx` means the Worker did not take the new routes or `PUBLIC_ORIGIN` is wrong; read the deploy output and `wrangler tail --env production` (never paste a token from it).

13. **Create the first invite.** Run `pnpm --filter @akasha/server invite -- --label "<owner's name>" --remote`. The script reads `PUBLIC_ORIGIN` from `[env.production.vars]` and inserts the invite into the remote `DIRECTORY` with `--env production`.
    Expected: one line `https://<hostname>/invite/<token>`. Then `curl -sS -I https://<hostname>/invite/<token>` answers `200`. The link works once and expires in 7 days.
    If it fails: `PUBLIC_ORIGIN not found` means step 5 broke the table headers of `wrangler.toml`; restore them. A database error means step 9. Hand the link only to the owner, in the session and never in a file, a log or a commit; a lost link is replaced by a new invite.

14. **Connect the apps.** Tell the owner to open the link, type a name and create a passkey; the page then shows the MCP address `https://<hostname>/mcp`. With Claude Code, run `claude mcp add --transport http akasha https://<hostname>/mcp` and have the owner approve in the browser. In the Claude app and in Grok Bot, the owner adds a custom connector with the same address, as in [Connect your AI](../connect-your-ai.md), and picks a role per app (`owner` for their own).
    Expected: after the browser approval an agent lists the tools (`remember`, `search`, `timeline`, ...), and a `remember` call from the owner role returns a `sourceId`.
    If it fails: an approval page that refuses the passkey is a `PUBLIC_ORIGIN` that does not match the address in the browser (step 5). An expired link needs a new invite (step 13).

15. **Report.** Tell the owner what ran, what each check printed, the hostname, and what is left to them.

## What the owner does themselves

- Sign in to Cloudflare (`wrangler login`) and choose the account when there are several.
- Choose the zone and the subdomain.
- Upgrade to Workers Paid when a binding or the custom domain needs it.
- Run `wrangler secret put TYPESAFE_API_KEY` if they want the Jev verifier.
- Open the invite link, create the passkey and approve each app's connection with its role.
- Keep the invite link private; ask for another invite, with `--owner <ownerId>` for a lost passkey, when needed.
