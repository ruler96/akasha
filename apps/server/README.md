# @akasha/server

The Worker: OAuth, passkeys, invites, the MCP tools and the Durable Object that holds one private database per owner. Architecture and trust boundaries are in [docs/architecture.md](../../docs/architecture.md).

## Scripts

| Command | What it does |
|---------|--------------|
| `pnpm --filter @akasha/server dev` | `wrangler dev --local` on http://localhost:8787 (set `TYPESAFE_API_KEY` with `--var TYPESAFE_API_KEY:<key>` or a gitignored `.dev.vars`) |
| `pnpm --filter @akasha/server migrate` | applies the D1 directory migrations to the local database |
| `pnpm --filter @akasha/server invite -- --label "Mom" [--owner <ownerId>] [--remote]` | creates an invite and prints its link |
| `pnpm --filter @akasha/server delete:owner -- --owner <ownerId> --confirm "<display name>" [--dry-run] [--remote]` | counts or deletes a suspended owner's data through the operator route; needs `AKASHA_OPERATOR_TOKEN` in the environment; `--remote` calls the production origin |
| `pnpm --filter @akasha/server token:local <role> [--origin <local url>] [--persist-to <dir>]` | creates a local owner with a software passkey and prints an OAuth grant; refuses any non-local origin; `--persist-to` writes the owner into the local database of a server started with the same `--persist-to` directory |
| `pnpm --filter @akasha/server test` | the Workers Vitest suite (real passkey crypto, Durable Objects, D1, KV) |
| `pnpm --filter @akasha/server typecheck` | `tsc --noEmit` |

## Configuration

`wrangler.toml` default environment is local (`akasha-local`, placeholder ids). `[env.production]` is `akasha` on `akasha.dhyegocalota.com.br` with `workers_dev = false`.

| Name | Kind | Meaning |
|------|------|---------|
| `PUBLIC_ORIGIN` | var | the origin users see; the passkey relying party id is its hostname and the expected origin of every ceremony |
| `JEV_DAILY_SPEND_CAP_USD` | var | required: the owner's daily USD cap on Jev calls (UTC day); at the cap verification defers |
| `EMBEDDING_DAILY_SPEND_CAP_USD` | var | required: the owner's daily USD cap on embedding calls (UTC day); at the cap the backfill defers to the next day |
| `EDGE_DAILY_SPEND_CAP_USD` | var | required: the owner's daily USD cap on edge extraction (local day); at the cap the edge jobs defer to the next day; the total edge cap still applies |
| `EDGE_TOTAL_SPEND_CAP_USD` | var | required: the owner's total USD cap on edge extraction across all days; at the cap the edge runner stops and the status reports the total limit reached (production US$6, dev and test US$4.5) |
| `JEV_SYSTEM_ONE_URL` | var | required: the TypeSafe System One URL the Jev verifier posts to; the e2e harness overrides it with a local Jev stub, and a missing value fails with a configuration error |
| `TRUSTED_REDIRECT_URIS` | var | comma-separated exact redirect URIs shown plainly on the consent page, besides loopback addresses; any other redirect URI needs its host typed by the person to approve |
| `TYPESAFE_API_KEY` | secret | the Jev verifier key; never in `wrangler.toml` |
| `OPERATOR_TOKEN` | secret | the bearer token of the owner deletion route; without it the route answers 404 |
| `DIRECTORY` | D1 | owners, passkeys, invites, WebAuthn challenges, spent refresh tokens, the box selection of each connection and its pending approvals (`migrations/`) |
| `OAUTH_KV` | KV | OAuth state (library-owned) |
| `BRAIN` | Durable Object `BrainStore` | one SQLite database per owner; named only in `src/brain-routing.ts` |
| `MEDIA` | R2 bucket `akasha-media` | owner media at `owners/<ownerId>/media/<sha256>`, served only at `/mcp/media/<sha256>` to the owner |
| `INVITE_LIMITER`, `AUTHORIZE_LIMITER`, `REGISTER_LIMITER`, `TOKEN_LIMITER` | rate limit | per client address, on the invite POSTs, on every `/authorize` and `/connection/approve` request, on `POST /register` and on `POST /token` |
| `MCP_LIMITER` | rate limit | per owner id, on `/mcp` |

The production ids (`database_id`, KV `id`) are all-zero placeholders until the operator fills them.

## Create an invite

1. Local: `pnpm --filter @akasha/server migrate`, then `pnpm --filter @akasha/server invite -- --label "Mom"`.
2. Production: `pnpm --filter @akasha/server invite -- --label "Mom" --remote` (needs Cloudflare access; the lead runs this).
3. Send the printed link `PUBLIC_ORIGIN/invite/<token>` to the person over a channel you trust. It works once and expires in 7 days (15 minutes for `--owner`).
4. To give an existing owner another passkey, add `--owner <ownerId>`: redeeming the link adds a passkey to that owner and creates no new one.

Only the SHA-256 of the token is stored. The token is printed once to the terminal and never logged.

The compatibility flag `global_fetch_strictly_public` is set so the OAuth provider can fetch client metadata documents.

## Suspend or remove an owner

Suspend first (every token of that owner is refused on its next call, and sign-in is refused):

```
wrangler d1 execute DIRECTORY --remote --env production --command "UPDATE owners SET suspended_at = datetime('now') WHERE id = '<ownerId>'"
```

Then remove it with the operator script: a `--dry-run` first, then the delete. The full procedure, with its expected results, is in [Delete an owner](../../docs/runbooks/deploy.md#delete-an-owner); the decision is [ADR 0023](../../docs/adr/0023-owner-deletion-is-an-operator-action-on-a-suspended-owner.md).
