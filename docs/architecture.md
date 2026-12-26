# Architecture

akasha is one Cloudflare Worker in front of one Durable Object per owner. A client AI reaches an owner's memory only through OAuth, and the owner id that picks the object comes only from a verified token. Decisions: [0004](adr/0004-one-durable-object-sqlite-database-per-owner.md), [0005](adr/0005-invite-only-sign-up-with-passkeys-and-no-email.md), [0006](adr/0006-oauth-2-1-with-pkce-resource-binding-and-rotating-tokens.md), [0007](adr/0007-multi-tenancy-as-built-state-placement-and-owner-tools.md).

## Request flow

```mermaid
sequenceDiagram
    participant Operator
    participant Person as Person (browser)
    participant Client as Client AI
    participant Worker
    participant Directory as D1 DIRECTORY
    participant KV as KV OAUTH_KV
    participant Routing as brain-routing
    participant Brain as BrainStore (one per owner)

    Operator->>Directory: invite CLI inserts SHA-256 of a one-time token
    Person->>Worker: GET /invite/token, POST options and verify
    Worker->>Directory: challenge (5 min, single use)
    Worker->>Directory: batch: owner, passkey, consume invite

    Client->>Worker: GET /authorize (PKCE S256, resource)
    Person->>Worker: POST /authorize/options, POST /authorize (passkey assertion, role)
    Worker->>Directory: consume challenge bound to this request and role
    Worker->>Directory: credential to owner, suspension, counter
    Worker->>Client: code, then token with props (ownerId, role, clientId)

    Client->>Worker: POST /mcp with bearer token
    Worker->>KV: OAuth library verifies token, audience and expiry
    Worker->>Routing: verified props
    Routing->>Directory: owner exists and is not suspended
    Routing->>Brain: idFromName(ownerId).serveMcp(request, grant, account capability for the owner role only)
    Brain-->>Client: tool result inside the role's slice
```

## Data model

| Store                       | Holds                                                                                                                                                                                | Key                         |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------- |
| D1 `DIRECTORY`              | `owners` (id, display name, suspended), `passkeys` (credential id, owner, public key, counter, transports), `invites` (token hash, label, optional owner to re-enroll, expiry, used), `challenges` (WebAuthn, 5-minute expiry, consumed atomically), `spent_refresh_tokens` (SHA-256 of every refresh token already presented, pruned after 30 days), `owner_deletions` (audit of each owner deletion run: counts and times) | owner id (uuid)             |
| KV `OAUTH_KV`               | OAuth clients, grants, codes and tokens (library-owned)                                                                                                                                     | token and challenge strings |
| Durable Object `BrainStore` | the graph (sources, entities, facts, edges, commitments, evidence, audit, full-text index, source chunk embeddings), the media links, extraction jobs and renditions, the enrichment queue, the read audit, `schema_version` | `idFromName(ownerId)`       |
| R2 `MEDIA`                  | the uploaded media files (originals and renditions)                                                                                                                                  | owner id and sha256         |
| Workers AI `AI`             | document, image and audio extraction, and embeddings of every source chunk and search query                                                                                         | none (stateless)            |
| Container `MEDIA_PREPARER`  | `MediaPreparationDurableContainer` (ffmpeg, poppler, ImageMagick, libheif; `standard-1`, on the Durable Object scheduling policy, at most 2 per owner) prepares video, long audio, scanned PDFs and HEIC/TIFF in the owner's Cloudflare account | none (stateless)            |

A `BrainStore` applies a versioned list of schema statements when it wakes (`schema_version` table, never `PRAGMA user_version`); a new change is appended to the list. The tools run against the object's own SQLite through a small adapter that implements the core `SqlDatabase` port, with transactions on `transactionSync`.

## Trust boundaries

1. **Internet to Worker.** Every POST that changes state needs `Origin` equal to `PUBLIC_ORIGIN`, a JSON body and a rate limit slot for the client address (client registration has its own limiter, and `GET /authorize` shares the authorize limiter); every body must declare a length within its cap (16 KiB, 1 MiB on `/mcp`) and is read through a size-capped stream; media uploads under `/mcp/media` are streamed with a declared length, up to 100 MiB in one request and 5 GiB in parts. The token endpoint refuses a refresh token that was already used and, when the token was one the grant issued, revokes its grant. `/mcp` has a per-owner limiter. HTML answers carry a nonce-based CSP, `Referrer-Policy: no-referrer`, `nosniff` and `no-store` (`nosniff` and `no-referrer` also on `/mcp`, `/register` and `/token`); invite tokens live in URLs and never leave in a referrer.
2. **Worker to owner.** The owner id enters only through the passkey sign-in (credential to owner in D1) or an invite redemption. After that it travels inside the OAuth token props. `adapters/object-stubs-adapter.ts` is the single module that turns it into an object stub (`brain-routing.ts` re-checks the owner row and suspension on every call and asks the adapter for the stub). A static test fails if any file other than that adapter, `adapters/environment.ts` (which reads the binding) and the environment declarations names the binding, and if any file other than the adapter calls `idFromName`.
3. **Owner to role.** The role is chosen at sign-in and fixed in the token; an app whose redirect URI is neither in `TRUSTED_REDIRECT_URIS` nor a loopback address is approved only after the person types its host. The object builds its tool server for that role; the policy functions in `@akasha/core` limit domains and the sensitivity ceiling. A client cannot widen it. Only the owner role also receives an `AccountCapability`, built in `brain-routing.ts` from the verified props, behind the owner-only tools (connections, passkeys, merge, `forget`, `correct_fact`, `review_fact`, boxes, import, export, restore, media, verification and move). Inside one owner, data is split into boxes ([ADR 0008](adr/0008-boxes-and-relationships-inside-one-owner.md)): every query is limited to the boxes visible to the role and the grant box set, and a box can be restricted so that only a grant that names it, and the owner, can read it.
4. **Brain to outside.** One service outside the owner's Cloudflare account: the Jev verifier (TypeSafe), called only when `TYPESAFE_API_KEY` is set, with the first 90,000 characters of the text of a `remember` (always), of an imported item that sets `verify: true`, or of a source named in `verify_sources`; its answer only flags and never changes data. Inside the account, the Worker calls Workers AI (extraction and embeddings) and the media container.
5. **Operator.** The operator creates invites with `wrangler d1 execute` from a machine with Cloudflare access. There is no admin HTTP surface.

## Configuration

`apps/server/wrangler.toml` has a local default environment (`akasha-local`) and `[env.production]` (`akasha` on `akasha.dhyegocalota.com.br`, with `workers_dev = false`). The compatibility flag `global_fetch_strictly_public` is set so the OAuth provider can fetch client metadata documents. The production ids and the deploy steps are in [Deploy](runbooks/deploy.md).

| Name | Kind | Meaning |
| ---- | ---- | ------- |
| `PUBLIC_ORIGIN` | var | the origin users see; the passkey relying party id is its hostname and the expected origin of every ceremony |
| `JEV_DAILY_SPEND_CAP_USD` | var | required: the owner's daily USD cap on Jev calls (UTC day); at the cap verification defers |
| `EMBEDDING_DAILY_SPEND_CAP_USD` | var | required: the owner's daily USD cap on embedding calls (UTC day); at the cap the backfill defers to the next day |
| `EDGE_DAILY_SPEND_CAP_USD` | var | required: the owner's daily USD cap on edge extraction (local day); at the cap the edge jobs defer to the next day; the total edge cap still applies |
| `EDGE_TOTAL_SPEND_CAP_USD` | var | required: the owner's total USD cap on edge extraction across all days; at the cap the edge runner stops and the status reports the total limit reached (US$4.5 in every environment) |
| `JEV_SYSTEM_ONE_URL` | var | required: the TypeSafe System One URL the Jev verifier posts to; the e2e harness overrides it with a local Jev stub, and a missing value fails with a configuration error |
| `TRUSTED_REDIRECT_URIS` | var | comma-separated exact redirect URIs shown plainly on the consent page, besides loopback addresses; any other redirect URI needs its host typed by the person to approve |
| `TYPESAFE_API_KEY` | secret | the Jev verifier key; never in `wrangler.toml` |
| `OPENROUTER_BASE_URL` | var | required: the OpenRouter API base URL the edge extractor posts to under `/chat/completions`; the e2e harness overrides it with a local stub |
| `OPENROUTER_API_KEY` | secret | the OpenRouter key of the edge extractor; without it edge jobs stay pending (`not_configured`), never failed; never in `wrangler.toml` |
| `OPERATOR_TOKEN` | secret | the bearer token of the owner deletion route; without it the route answers 404 |
| `EXPOSE_SQL_ERROR_CAUSE` | var | test only: when set to the enabled value the storage errors carry the SQL cause; no wrangler configuration, local, production or e2e, sets it |
| `DIRECTORY` | D1 | owners, passkeys, invites, WebAuthn challenges, spent refresh tokens, the box selection of each connection and its pending approvals (`migrations/`) |
| `OAUTH_KV` | KV | OAuth state (library-owned) |
| `BRAIN` | Durable Object `BrainStore` | one SQLite database per owner; named only in `src/adapters/object-stubs-adapter.ts`, read through `src/adapters/environment.ts` |
| `MEDIA` | R2 bucket `akasha-media` | owner media at `owners/<ownerId>/media/<sha256>`, served only at `/mcp/media/<sha256>` to the owner |
| `MEDIA_PREPARER` | Durable Object `MediaPreparationDurableContainer` | the media container that prepares one original per instance |
| `AI` | Workers AI | extraction and embeddings |
| `INVITE_LIMITER`, `AUTHORIZE_LIMITER`, `REGISTER_LIMITER`, `TOKEN_LIMITER` | rate limit | per client address, on the invite POSTs, on every `/authorize` and `/connection/approve` request, on `POST /register` and on `POST /token` |
| `MCP_LIMITER` | rate limit | per owner id, on `/mcp` |

## Limits

<!-- generated:limits -->
| Limit                                          | Value              |
| ---------------------------------------------- | ------------------ |
| Characters in one remembered text              | 200,000 characters |
| Characters of a text the source verifier reads | 90,000 characters  |
| Characters in a statement                      | 2,000 characters   |
| Characters in a title                          | 300 characters     |
| Items per import batch                         | 50 items           |
| Size of one import batch                       | 768 KiB            |
| Media files per import                         | 20 items           |
| Sources per `verify_sources` call              | 20 items           |
| Sources per `move_sources` call                | 50 items           |
| Attachments per `attach_media` call            | 50 items           |
| Records per `restore_records` batch            | 200 items          |
| Text media file                                | 100 MiB            |
| Document media file                            | 20 MiB             |
| Image media file                               | 15 MiB             |
| Audio media file                               | 25 MiB             |
| Any media file                                 | 100 MiB            |
<!-- /generated:limits -->

## Vendor code and adapters

- **V. Vendor only in adapters.** Outside `adapters/` folders and accepted adapter packages, no file name, import, exported name or type may contain vendor vocabulary (`d1`, `r2`, `kv`, `workers-ai`, `durable-object`, `openrouter`, `typesafe`, `jev`, `cloudflare`, `McpServer`). Local tools (`docker`, `ffmpeg`, `magick`, `poppler`, `wrangler`) are allowed only in adapters and test roots. Exemptions are listed by symbol in the gate, never by file. Existing violations are counted in `tools/architecture/architecture-ratchet.json`, which can only shrink.
  - Right: `apps/server/src/adapters/embedder-adapter.ts` owns the Workers AI call; business code imports only the port type.
  - Wrong: `apps/server/src/workers-ai-embedding.ts` exporting `workersAiEmbedding`.
- **W. Adapters only invert dependencies.** A file in `adapters/` may import `@akasha/*` packages, external packages and constants, and files of its own `adapters/` folder. A runtime import of the app's own business code (a relative import outside `adapters/`) fails the gate; business policy does not belong in an adapter.
  - Right: `import { instantOf } from '@akasha/core';` in an adapter.
  - Wrong: `import { instantOf } from '../time';` in an adapter.

## Where things are

| Concern                              | File                                                                           |
| ------------------------------------ | ------------------------------------------------------------------------------ |
| Worker entry, Durable Object subclass | `apps/server/src/index.ts`                                                     |
| OAuth provider wiring and fetch routing | `apps/server/src/adapters/oauth-adapter.ts`
| Owner to object stub (only place)    | `apps/server/src/adapters/object-stubs-adapter.ts`                             |
| The Durable Object and its schema    | `apps/server/src/brain-core.ts`, `apps/server/src/adapters/durable-brain-store.ts`, `libs/store-sqlite/src/brain-schema.ts`, `apps/server/src/adapters/durable-sql-database.ts` |
| Sign-in at `/authorize`              | `apps/server/src/authorization.ts`                                             |
| Invites and registration             | `apps/server/src/invites.ts`, `invite-token.ts`                                |
| WebAuthn and challenges              | `apps/server/src/adapters/passkey-library-adapter.ts`, `passkey-port.ts`, `challenges.ts`, `passkey-schemas.ts`           |
| Directory queries                    | `apps/server/src/directory.ts`                                                 |
| Owner tools and their capability     | `apps/server/src/owner-tools.ts`, `owner-data-tools.ts`, `account-capability.ts` |
| Media extraction and preparation     | `apps/server/src/adapters/extractor-adapter.ts`, `adapters/durable-media-preparation-container.ts`, `apps/media-container` |
| Source embeddings                    | `apps/server/src/adapters/embedder-adapter.ts`, `libs/core/src/source-vectors.ts`        |
| Refresh token reuse guard            | `apps/server/src/refresh-reuse.ts`                                             |
| Redirect host confirmation           | `apps/server/src/redirect-confirmation.ts`                                     |
| Body caps                            | `apps/server/src/request-body.ts`                                              |
| Client registration limits           | `apps/server/src/registration.ts`                                              |
| Page hardening and browser script    | `apps/server/src/responses.ts`, `page-script.ts`                               |
