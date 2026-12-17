# 0006. OAuth 2.1 with PKCE S256, resource binding and rotating tokens

- Status: Accepted; amended by [0007](0007-multi-tenancy-as-built-state-placement-and-owner-tools.md)
- Date: 2026-12-16
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: the PoC's OAuth provider; the MCP authorization specification; todz ADR on refresh tokens

## Context

MCP clients (Claude app, Grok Bot, Claude Code) must act for one owner without ever holding a long-lived secret that opens everything. Different clients deserve different views: a legal agent must not read health.

## Decision

- The Worker is an OAuth 2.1 authorization server (`@cloudflare/workers-oauth-provider`): authorization code with PKCE `S256` only; no implicit flow, no plain challenge.
- Tokens are bound to the resource (the MCP endpoint) they were requested for and refused elsewhere.
- Access tokens last 15 minutes. Refresh tokens rotate on every use, and a connection expires after 30 days without use (`REFRESH_TOKEN_IDLE_SECONDS`).
- **Reuse revokes the whole grant.** The library alone accepts the current refresh token and the one before it, and gives no hook that reveals which token was presented. So the Worker guards the token endpoint in front of the library: for `grant_type=refresh_token` it takes the SHA-256 of the presented token and inserts it into the D1 table `spent_refresh_tokens` (`token_hash` primary key, `grant_id`, `owner_id`, `spent_at`) with `INSERT ... ON CONFLICT DO NOTHING`. A token has the shape `ownerId:grantId:secret` (the library splits on `:` and requires three parts), which gives the grant to revoke. If the insert changes no row the token was already spent: the Worker loads the grant from `OAUTH_KV` (`grant:ownerId:grantId`) and, only when the SHA-256 of the presented token equals the grant's current or previous refresh token id, revokes it with the provider's `revokeGrant`, so the newest refresh and access tokens stop working; either way it answers `invalid_grant`. A forged token that merely names a grant, even two at once, never revokes it, and a token older than the previous generation is refused by the library without revoking. Two simultaneous uses of one token cannot both pass the insert. If the library then refuses the request (wrong client, forged secret), or throws, the row is deleted, so a token the provider never accepted is never recorded and cannot be used to revoke a real grant by replay. Rows older than the refresh lifetime are pruned in the same batch as every insert. A client that loses the response to a successful refresh and retries is treated as a replay and signs in again; that is the price of the rule.
- At consent the owner picks a role for the grant (`owner`, `mentor`, `legal`, `finance`, `health`, `content`, `chief_of_staff`). No role is preselected and the server refuses a sign-in without one. Each option carries a one-line description generated from the policy table. The role fixes the readable domains and the sensitivity ceiling for every call under that grant; the client cannot widen it. The role is bound into the authentication challenge, so options issued for one role cannot sign in as another.
- The consent page treats the client as unverified: it shows the self-declared name, the `client_id`, the resource, the redirect host in large type ("Returns to host"), and an "Unverified app" warning. There is no "verified domain" label: a client identified by a metadata document (CIMD, `global_fetch_strictly_public`) names its own host, so showing it as verified would mislead. A redirect URI on the `TRUSTED_REDIRECT_URIS` list (exact URIs: `https://claude.ai/api/mcp/auth_callback` and `https://claude.com/api/mcp/auth_callback`, with no query, fragment or user info; registration already refuses redirect URIs with user info) or a loopback redirect (`http`, `localhost`, `127.0.0.1` or `[::1]`, any port and path) is shown plainly. Any other redirect URI makes the page ask the person to type that host before the passkey button enables, and the server refuses the sign-in unless the typed host matches; the typed host is bound into the challenge digest like the role.
- Dynamic registration is rate limited per address (`REGISTER_LIMITER`) and capped at 64 characters of `client_name` and 5 `redirect_uris`.
- The owner lists and revokes grants with the owner-only tools `list_connections` and `revoke_connection`; revocation takes effect on the next call.

## Alternatives considered

| Option                                             | Pros                                                             | Cons                                          | Why not                             |
| -------------------------------------------------- | ---------------------------------------------------------------- | --------------------------------------------- | ----------------------------------- |
| OAuth 2.1, PKCE, rotation, per-grant role (chosen) | standard clients work; short exposure; least privilege per agent | a guard in front of the token endpoint, one D1 table |                                     |
| Static API keys per client                         | trivial                                                          | long-lived, all-or-nothing, hard to rotate    | a leaked key exposes the brain      |
| Long-lived access tokens                           | no refresh                                                       | a stolen token works for weeks                | too much exposure for intimate data |
| One role for every client                          | simple consent                                                   | a content agent could read health             | breaks the slice model              |

## Consequences

- Role enforcement lives in one policy function in `libs/core`, used by every tool.
- Auth tests cover PKCE failure, wrong resource, expiry, rotation, reuse of the previous refresh token, forged concurrent tokens, a throwing provider, concurrent use, the 30-day idle lifetime, role binding, host confirmation and revocation.
- A change to grants or tokens is 🔴 and needs an ADR.

## Revisit when

- A client cannot do PKCE S256, finer scopes than roles are needed, or the library gains a reuse-revocation hook (then the guard can go).
