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
- Access tokens last 15 minutes. Refresh tokens last 7 days (`REFRESH_TOKEN_TTL_SECONDS`) and rotate on every use. The library accepts the current refresh token and the one immediately before it; a token two rotations old fails with `invalid_grant`. The library has no hook that reveals reuse of the superseded token: `onError` gets the reason without a grant id and `tokenExchangeCallback` cannot tell which token was presented. So reuse does not revoke the grant automatically. The remedy is manual: the owner lists connections with `list_connections` and cuts one with `revoke_connection`.
- At consent the owner picks a role for the grant (`owner`, `mentor`, `legal`, `finance`, `health`, `content`, `chief_of_staff`). No role is preselected and the server refuses a sign-in without one. Each option carries a one-line description generated from the policy table. The role fixes the readable domains and the sensitivity ceiling for every call under that grant; the client cannot widen it. The role is bound into the authentication challenge, so options issued for one role cannot sign in as another.
- The consent page treats the client as unverified: it shows the self-declared name, the `client_id`, the resource, the redirect host in large type ("akasha sends access to: host"), and an "Unverified app" warning. A client identified by a metadata document (CIMD, `global_fetch_strictly_public`) also shows its verified domain.
- Dynamic registration is rate limited per address (`REGISTER_LIMITER`) and capped at 64 characters of `client_name` and 5 `redirect_uris`.
- The owner lists and revokes grants with the owner-only tools `list_connections` and `revoke_connection`; revocation takes effect on the next call.

## Alternatives considered

| Option                                             | Pros                                                             | Cons                                          | Why not                             |
| -------------------------------------------------- | ---------------------------------------------------------------- | --------------------------------------------- | ----------------------------------- |
| OAuth 2.1, PKCE, rotation, per-grant role (chosen) | standard clients work; short exposure; least privilege per agent | no automatic revocation on refresh reuse      |                                     |
| Static API keys per client                         | trivial                                                          | long-lived, all-or-nothing, hard to rotate    | a leaked key exposes the brain      |
| Long-lived access tokens                           | no refresh                                                       | a stolen token works for weeks                | too much exposure for intimate data |
| One role for every client                          | simple consent                                                   | a content agent could read health             | breaks the slice model              |

## Consequences

- Role enforcement lives in one policy function in `libs/core`, used by every tool.
- Auth tests cover PKCE failure, wrong resource, expiry, rotation, the 7-day lifetime, role binding and revocation.
- A change to grants or tokens is 🔴 and needs an ADR.

## Revisit when

- A client cannot do PKCE S256, or finer scopes than roles are needed.
