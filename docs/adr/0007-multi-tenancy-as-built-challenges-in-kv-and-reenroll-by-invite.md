# 0007. Multi-tenancy as built: where each piece of state lives and what changed from 0004 to 0006

- Status: Accepted
- Date: 2026-12-16
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [ADR 0004](0004-one-durable-object-sqlite-database-per-owner.md), [ADR 0005](0005-invite-only-sign-up-with-passkeys-and-no-email.md), [ADR 0006](0006-oauth-2-1-with-pkce-resource-binding-and-rotating-tokens.md); the todz routing module and static guard; a spike that ran FTS5, `blockConcurrencyWhile` and `transactionSync` in Durable Object SQLite under the Workers Vitest pool

## Context

ADRs 0004 to 0006 fixed the shape: one Durable Object per owner, invite-only passkeys, OAuth with per-grant roles. Building it showed four places where the text promised more than the shipped code, or placed state somewhere the OAuth library does not allow. This record states what is built. It amends 0004 to 0006; it does not replace them.

## Decision

- **State placement.** D1 (`DIRECTORY`) holds `owners`, `passkeys` and `invites` only. OAuth clients, grants, codes and tokens live in the KV namespace the OAuth library owns (`OAUTH_KV`), keyed by owner id inside the token. WebAuthn challenges are short-lived KV entries (5 minutes, deleted when presented). The graph, the enrichment queue and the read audit live only in the owner's `BrainStore`.
- **Routing.** `brain-routing.ts` is the only module that names `env.BRAIN` or calls `idFromName`; a static test fails the build if any other file under `apps/server/src` does. It reads the owner id only from the verified token props, re-checks the owner row and the suspension on every call, and answers a missing, suspended or malformed owner with one identical 401.
- **The challenge is the form token.** `/authorize` has no separate form token. The sign-in challenge is single use, expires in 5 minutes and is bound to a digest of the exact authorization request (client, redirect URI, state, PKCE challenge, resource, scope), so an assertion obtained for one request cannot complete another. The POST must also carry `Origin` equal to `PUBLIC_ORIGIN` and a JSON body.
- **More passkeys by re-enroll invite.** 0005 said further passkeys are added from a signed-in session. There is no browser session in this design (OAuth codes only), so an owner who wants a second passkey, or lost the only one, gets a re-enroll invite from the operator CLI (`--owner <ownerId>`): redeeming it adds a passkey to that owner and creates nothing else.
- **No grant list or revoke screen yet.** 0006 promised the owner can list and revoke grants. This phase ships no such screen. Suspending the owner revokes every token at once, because the routing module checks the owner row on each call. Invite creation is recorded only by the row's `created_at`, `expires_at` and `used_at`; there is no separate audit table.
- **Rate limits** use Workers Rate Limiting bindings keyed by `cf-connecting-ip`; a request without that header is refused.

## Alternatives considered

| Option                                   | Pros                                                          | Cons                                                                                       | Why not                                                                                   |
| ---------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| Challenge doubles as form token (chosen) | one single-use secret, bound to the request, no extra storage | the binding is the digest of the query, so a client must send the same query to both calls | the extra token adds no property the challenge lacks                                      |
| Separate HMAC form token                 | familiar pattern                                              | needs a signing secret, a second value to keep in step                                     | a secret to manage for no gain                                                            |
| Challenges in a Durable Object           | atomic single use                                             | a second object class and a second routing path next to the guard                          | the invite redemption and the counter check already make a replay harmless; revisit below |
| OAuth state in D1                        | one store                                                     | the library keeps its state in KV and cannot be pointed elsewhere                          | not possible without forking                                                              |
| Re-enroll from a signed-in session       | no operator step                                              | needs browser sessions, a new attack surface                                               | the operator CLI already exists and is audited by the invite row                          |

## Consequences

- Deleting an owner is: delete the directory rows, delete the `BrainStore` data, and let KV entries expire or sweep the owner's token prefix.
- KV `get` then `delete` is not atomic and propagates in up to a minute. A challenge presented twice at the same moment from two places could both be read. The assertion path is still protected by the signature counter compare-and-swap in D1 (a replay of the same assertion fails when the counter does not advance) and the registration path by the atomic invite redemption.
- The static guard test, not code review, enforces routing. Adding any new place that needs a brain means adding it to the routing module.
- Local development uses the same code: `wrangler dev` runs the Durable Object, D1, KV and rate limit bindings locally.

## Evidence

- `apps/server/test/isolation.test.ts`: owner A against owner B through every tool, suspended and removed owners, identical refusals.
- `apps/server/test/static-guard.test.ts`: the routing guard.
- `apps/server/test/passkey-authorization.test.ts` and `invites.test.ts`: real WebCrypto passkeys with a software authenticator, wrong origin, wrong relying party hash, reused and expired challenge, unknown credential, counter regression, missing user verification, concurrent invite use.

## Revisit when

- A session or a grant screen is built (then re-enroll can also happen signed in, and revocation gets its own tool).
- Challenge replay across regions shows up in practice (move challenges into a Durable Object).
- A second Workers account or region serves the same hostname.
