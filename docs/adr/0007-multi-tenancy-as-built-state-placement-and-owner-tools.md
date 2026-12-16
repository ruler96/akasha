# 0007. Multi-tenancy as built: state placement, owner tools and what changed from 0004 to 0006

- Status: Accepted
- Date: 2026-12-16
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [ADR 0004](0004-one-durable-object-sqlite-database-per-owner.md), [ADR 0005](0005-invite-only-sign-up-with-passkeys-and-no-email.md), [ADR 0006](0006-oauth-2-1-with-pkce-resource-binding-and-rotating-tokens.md); the todz routing module and static guard; a spike that ran FTS5, `blockConcurrencyWhile` and `transactionSync` in Durable Object SQLite under the Workers Vitest pool

## Context

ADRs 0004 to 0006 fixed the shape: one Durable Object per owner, invite-only passkeys, OAuth with per-grant roles. Building it showed four places where the text promised more than the shipped code, or placed state somewhere the OAuth library does not allow. This record states what is built. It amends 0004 to 0006; it does not replace them.

## Decision

- **State placement.** D1 (`DIRECTORY`) holds `owners`, `passkeys`, `invites`, `challenges` and `spent_refresh_tokens` (see 0006). OAuth clients, grants, codes and tokens live in the KV namespace the OAuth library owns (`OAUTH_KV`), keyed by owner id inside the token. WebAuthn challenges are D1 rows that expire in 5 minutes and are consumed atomically with `DELETE ... WHERE challenge = ? AND expires_at > ? RETURNING ...`, so a presentation spends the challenge whether or not it then verifies, and two simultaneous presentations cannot both win. Every save also purges expired rows. The graph, the enrichment queue and the read audit live only in the owner's `BrainStore`.
- **Routing.** `brain-routing.ts` is the only module that names `env.BRAIN` or calls `idFromName`; a static test fails the build if any other file under `apps/server/src` does. It reads the owner id only from the verified token props, re-checks the owner row and the suspension on every call, and answers a missing, suspended or malformed owner with one identical 401.
- **The challenge is the form token.** `/authorize` has no separate form token. The sign-in challenge is single use, expires in 5 minutes and is bound to a digest of the exact authorization request (client, redirect URI, state, PKCE challenge, resource, scope) the chosen role and, for a redirect host outside `TRUSTED_REDIRECT_HOSTS`, the host the person typed, so an assertion obtained for one request cannot complete another. The POST must also carry `Origin` equal to `PUBLIC_ORIGIN` and a JSON body; `GET /authorize` is rate limited per address as well, since it can make the server fetch a client metadata document.
- **More passkeys by re-enroll invite.** 0005 said further passkeys are added from a signed-in session. There is no browser session in this design (OAuth codes only), so an owner who wants a second passkey, or lost the only one, gets a re-enroll invite from the operator CLI (`--owner <ownerId>`): redeeming it adds a passkey to that owner and creates nothing else.
- **Owner tools through a capability.** Listing and revoking connections and passkeys, and merging entities, are tools offered only to the `owner` role: `list_connections`, `revoke_connection(grantId)`, `list_passkeys`, `revoke_passkey(credentialIdPrefix)` (refuses the last passkey and, when it succeeds, revokes every grant of the owner), `merge_entities(fromEntityId, intoEntityId)`, `forget(sourceId)` and `correct_fact(factId, newObject, validFrom)`. The last two are owner-only because they destroy or rewrite stored memory. The directory and the OAuth helpers must stay out of the tool and brain code, so `brain-routing.ts` builds an `AccountCapability` (an `RpcTarget`) from the verified token props only, closing over the owner id, the directory and the OAuth helpers, and only for the owner role. It reaches the Durable Object as an argument of `serveMcp`, which registers the owner tools only when it receives one. The tools take no owner id argument, so one owner cannot name another's grants or passkeys. Static tests fail if any module but routing constructs the capability or if a tool or brain module names `DIRECTORY`, `OAUTH_KV`, `OAUTH_PROVIDER` or `getOAuthApi`.
- **Limits on `/mcp`.** A per-owner rate limit (`MCP_LIMITER`, keyed by the owner id after the props are verified), a 1 MiB body cap, and named maximums on every free string and list in the tool schemas (for example `text` 200000, `terms` 20 items of 100 characters, `title` 300).
- **Body caps everywhere.** Every request with a body is refused with 413 when it declares a `Content-Length` above its cap (16 KiB on every public route, 1 MiB on `/mcp`). Every body, declared or not (HTTP/2 clients may omit the header), is read through a stream that stops at the cap, so neither a lying header nor a missing one can exceed it. The check runs before any handler reads the body.
- **Erasure and dedupe.** Sources are unique per (content hash, domain, sensitivity), so a repeated text in another scope is a new source and nothing about another scope is revealed. Entities and aliases record the source that created them. `forget` deletes every alias whose origin is the forgotten source, whether or not its entity is still referenced; deletes the entities it created that nothing references, with every alias they hold; and, for an entity it created that other sources still reference, replaces the canonical name with the oldest alias another source gave it (kept as is when there is none, or when that name already belongs to another entity in the scope). Entity creation runs in the same transaction as the intake. The storage adapter turns every database failure into the single message `Storage error`. Audit details never hold memory content, and the read audit stores the tool name and the result count only.
- **Ambiguous names.** A write that carries a scope (`remember` with a classification, `submit_enrichment`) attaches only to an entity in exactly that domain and sensitivity; with none it creates one, so a public note can never attach to, or surface the name of, a secret entity. A read with no scope resolves to the highest sensitivity visible to the role, then the lowest id. The owner can merge duplicates with `merge_entities`. A commitment whose owner entity is outside the role's scope shows the owner as `someone`.
- **Verifier logs.** The verifier and TypeSafe client log the HTTP status and a fixed message, never the response body.
- **Rate limits** use Workers Rate Limiting bindings: `INVITE_LIMITER`, `AUTHORIZE_LIMITER` (every `/authorize` request, GET and POST) and `REGISTER_LIMITER` are keyed by `cf-connecting-ip` (a request without that header is refused); `MCP_LIMITER` is keyed by the owner id.
- **Client metadata documents.** `global_fetch_strictly_public` is set so the provider can fetch an `https` `client_id` document; a test serves one and checks the consent page, which makes no claim that the document's domain is verified.
- **Hidden by default.** `HEAD` on `/invite/:token` and `/authorize` answers like `GET` with no body.

## Alternatives considered

| Option                                   | Pros                                                          | Cons                                                                                       | Why not                                                                                   |
| ---------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| Challenge doubles as form token (chosen) | one single-use secret, bound to the request, no extra storage | the binding is the digest of the query, so a client must send the same query to both calls | the extra token adds no property the challenge lacks                                      |
| Separate HMAC form token                 | familiar pattern                                              | needs a signing secret, a second value to keep in step                                     | a secret to manage for no gain                                                            |
| Challenges in KV (first build)           | no table                                                      | `get` then `delete` is not atomic, so two presentations could both pass                    | replaced by the atomic D1 delete                                                          |
| Challenges in a Durable Object           | atomic single use                                             | a second object class and a second routing path next to the guard                          | one D1 statement is atomic enough                                                         |
| OAuth state in D1                        | one store                                                     | the library keeps its state in KV and cannot be pointed elsewhere                          | not possible without forking                                                              |
| Re-enroll from a signed-in session       | no operator step                                              | needs browser sessions, a new attack surface                                               | the operator CLI already exists and is audited by the invite row                          |

## Consequences

- Deleting an owner is: delete the directory rows, delete the `BrainStore` data, and let KV entries expire or sweep the owner's token prefix.
- Replay protection is the atomic single-use challenge. The signature counter compare-and-swap is not replay protection: synced passkeys report a counter of 0, so the counter often does not advance.
- Reusing a spent refresh token revokes its whole grant (see 0006); `revoke_connection` remains for cutting an app off by hand.
- The static guard test, not code review, enforces routing. Adding any new place that needs a brain means adding it to the routing module.
- Local development uses the same code: `wrangler dev` runs the Durable Object, D1, KV and rate limit bindings locally.

## Evidence

- `apps/server/test/isolation.test.ts`: owner A against owner B through every tool, suspended and removed owners, identical refusals.
- `apps/server/test/owner-tools.test.ts`, `refresh-reuse.test.ts`, `redirect-confirmation.test.ts`, `request-body.test.ts`, `challenges.test.ts`, `limits.test.ts`, `registration.test.ts`, `entities.test.ts`, `head.test.ts`, `client-metadata.test.ts`.
- `apps/server/test/static-guard.test.ts`: the routing guard.
- `apps/server/test/passkey-authorization.test.ts` and `invites.test.ts`: real WebCrypto passkeys with a software authenticator, wrong origin, wrong relying party hash, reused and expired challenge, unknown credential, counter regression, missing user verification, concurrent invite use.

## Revisit when

- A session is built (then re-enroll can also happen signed in).
- The OAuth library offers a reuse-revocation hook, or the first-party hosts change.
- A second Workers account or region serves the same hostname.
