# Architecture

akasha is one Cloudflare Worker in front of one Durable Object per owner. A client AI reaches an owner's memory only through OAuth, and the owner id that picks the object comes only from a verified token. Decisions: [0004](adr/0004-one-durable-object-sqlite-database-per-owner.md), [0005](adr/0005-invite-only-sign-up-with-passkeys-and-no-email.md), [0006](adr/0006-oauth-2-1-with-pkce-resource-binding-and-rotating-tokens.md), [0007](adr/0007-multi-tenancy-as-built-challenges-in-kv-and-reenroll-by-invite.md).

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
    Worker->>KV: challenge (5 min, single use)
    Worker->>Directory: batch: owner, passkey, consume invite

    Client->>Worker: GET /authorize (PKCE S256, resource)
    Person->>Worker: POST /authorize/options, POST /authorize (passkey assertion, role)
    Worker->>KV: consume challenge bound to this request
    Worker->>Directory: credential to owner, suspension, counter
    Worker->>Client: code, then token with props (ownerId, role, clientId)

    Client->>Worker: POST /mcp with bearer token
    Worker->>KV: OAuth library verifies token, audience and expiry
    Worker->>Routing: verified props
    Routing->>Directory: owner exists and is not suspended
    Routing->>Brain: idFromName(ownerId).serveMcp(request, role, clientId)
    Brain-->>Client: tool result inside the role's slice
```

## Data model

| Store                       | Holds                                                                                                                                                                                | Key                         |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------- |
| D1 `DIRECTORY`              | `owners` (id, display name, suspended), `passkeys` (credential id, owner, public key, counter, transports), `invites` (token hash, label, optional owner to re-enroll, expiry, used) | owner id (uuid)             |
| KV `OAUTH_KV`               | OAuth clients, grants, codes and tokens (library-owned); WebAuthn challenges with a 5-minute expiry                                                                                  | token and challenge strings |
| Durable Object `BrainStore` | the graph (sources, entities, facts, edges, commitments, evidence, audit, full-text index), the enrichment queue, the read audit, `schema_version`                                   | `idFromName(ownerId)`       |

A `BrainStore` applies a versioned list of schema statements when it wakes (`schema_version` table, never `PRAGMA user_version`); a new change is appended to the list. The tools run against the object's own SQLite through a small adapter that implements the core `SqlDatabase` port, with transactions on `transactionSync`.

## Trust boundaries

1. **Internet to Worker.** Every POST that changes state needs `Origin` equal to `PUBLIC_ORIGIN`, a JSON body and a rate limit slot for the client address. HTML answers carry a nonce-based CSP, `Referrer-Policy: no-referrer`, `nosniff` and `no-store`; invite tokens live in URLs and never leave in a referrer.
2. **Worker to owner.** The owner id enters only through the passkey sign-in (credential to owner in D1) or an invite redemption. After that it travels inside the OAuth token props. `brain-routing.ts` is the single module that turns it into an object stub, and it re-checks the owner row and suspension on every call. A static test fails if any other source file names the binding or `idFromName`.
3. **Owner to role.** The role is chosen at sign-in and fixed in the token. The object builds its tool server for that role; the policy functions in `@akasha/core` limit domains and the sensitivity ceiling. A client cannot widen it.
4. **Brain to outside.** The only outbound call is the Jev verifier (TypeSafe) with the text of one `remember`; its answer only flags and never changes data.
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
| Page hardening and browser script    | `apps/server/src/responses.ts`, `page-script.ts`                               |
