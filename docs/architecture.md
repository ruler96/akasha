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
| Durable Object `BrainStore` | the graph (sources, entities, facts, edges, commitments, evidence, audit, full-text index), the enrichment queue, the read audit, `schema_version`                                   | `idFromName(ownerId)`       |

A `BrainStore` applies a versioned list of schema statements when it wakes (`schema_version` table, never `PRAGMA user_version`); a new change is appended to the list. The tools run against the object's own SQLite through a small adapter that implements the core `SqlDatabase` port, with transactions on `transactionSync`.

## Trust boundaries

1. **Internet to Worker.** Every POST that changes state needs `Origin` equal to `PUBLIC_ORIGIN`, a JSON body and a rate limit slot for the client address (client registration has its own limiter, and `GET /authorize` shares the authorize limiter); every body must declare a length within its cap (16 KiB, 1 MiB on `/mcp`) and is read through a size-capped stream. The token endpoint refuses a refresh token that was already used and, when the token was one the grant issued, revokes its grant. `/mcp` has a per-owner limiter. HTML answers carry a nonce-based CSP, `Referrer-Policy: no-referrer`, `nosniff` and `no-store` (`nosniff` and `no-referrer` also on `/mcp`, `/register` and `/token`); invite tokens live in URLs and never leave in a referrer.
2. **Worker to owner.** The owner id enters only through the passkey sign-in (credential to owner in D1) or an invite redemption. After that it travels inside the OAuth token props. `brain-routing.ts` is the single module that turns it into an object stub, and it re-checks the owner row and suspension on every call. A static test fails if any other source file names the binding or `idFromName`.
3. **Owner to role.** The role is chosen at sign-in and fixed in the token; an app whose redirect URI is neither in `TRUSTED_REDIRECT_URIS` nor a loopback address is approved only after the person types its host. The object builds its tool server for that role; the policy functions in `@akasha/core` limit domains and the sensitivity ceiling. A client cannot widen it. Only the owner role also receives an `AccountCapability`, built in `brain-routing.ts` from the verified props, behind the owner-only tools (connections, passkeys, merge, `forget`, `correct_fact`, `review_fact`). Inside one owner, data is split into boxes ([ADR 0008](adr/0008-boxes-and-relationships-inside-one-owner.md)): every query is limited to the boxes visible to the role and the grant box set, and a box can be restricted so that only a grant that names it, and the owner, can read it.
4. **Brain to outside.** The only outbound call is the Jev verifier (TypeSafe), made only when `TYPESAFE_API_KEY` is set, with the first 90,000 characters of the text of one `remember`; its answer only flags and never changes data.
5. **Operator.** The operator creates invites with `wrangler d1 execute` from a machine with Cloudflare access. There is no admin HTTP surface.

## Where things are

| Concern                              | File                                                                           |
| ------------------------------------ | ------------------------------------------------------------------------------ |
| Worker entry, OAuth provider wiring  | `apps/server/src/index.ts`                                                     |
| Owner to object routing (only place) | `apps/server/src/brain-routing.ts`                                             |
| The Durable Object and its schema    | `apps/server/src/brain-store.ts`, `brain-schema.ts`, `durable-sql-database.ts` |
| Sign-in at `/authorize`              | `apps/server/src/authorization.ts`                                             |
| Invites and registration             | `apps/server/src/invites.ts`, `invite-token.ts`                                |
| WebAuthn and challenges              | `apps/server/src/passkeys.ts`, `challenges.ts`, `passkey-schemas.ts`           |
| Directory queries                    | `apps/server/src/directory.ts`                                                 |
| Owner tools and their capability     | `apps/server/src/owner-tools.ts`, `owner-data-tools.ts`, `account-capability.ts` |
| Refresh token reuse guard            | `apps/server/src/refresh-reuse.ts`                                             |
| Redirect host confirmation           | `apps/server/src/redirect-confirmation.ts`                                     |
| Body caps                            | `apps/server/src/request-body.ts`                                              |
| Client registration limits           | `apps/server/src/registration.ts`                                              |
| Page hardening and browser script    | `apps/server/src/responses.ts`, `page-script.ts`                               |
