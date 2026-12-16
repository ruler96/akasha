# 0006. OAuth 2.1 with PKCE S256, resource binding and rotating tokens

- Status: Accepted; amended by [0007](0007-multi-tenancy-as-built-challenges-in-kv-and-reenroll-by-invite.md)
- Date: 2026-12-16
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: the PoC's OAuth provider; the MCP authorization specification; todz ADR on refresh tokens

## Context

MCP clients (Claude app, Grok Bot, Claude Code) must act for one owner without ever holding a long-lived secret that opens everything. Different clients deserve different views: a legal agent must not read health.

## Decision

- The Worker is an OAuth 2.1 authorization server (`@cloudflare/workers-oauth-provider`): authorization code with PKCE `S256` only; no implicit flow, no plain challenge.
- Tokens are bound to the resource (the MCP endpoint) they were requested for and refused elsewhere.
- Access tokens last 15 minutes. Refresh tokens last 30 days and rotate on every use; reuse of a rotated token revokes the grant.
- At consent the owner picks a role for the grant (`owner`, `mentor`, `legal`, `finance`, `health`, `content`, `chief_of_staff`). The role fixes the readable domains and the sensitivity ceiling for every call under that grant; the client cannot widen it.
- The owner can list and revoke grants; revocation takes effect on the next call.

## Alternatives considered

| Option                                             | Pros                                                             | Cons                                          | Why not                             |
| -------------------------------------------------- | ---------------------------------------------------------------- | --------------------------------------------- | ----------------------------------- |
| OAuth 2.1, PKCE, rotation, per-grant role (chosen) | standard clients work; short exposure; least privilege per agent | refresh handling and reuse detection to build |                                     |
| Static API keys per client                         | trivial                                                          | long-lived, all-or-nothing, hard to rotate    | a leaked key exposes the brain      |
| Long-lived access tokens                           | no refresh                                                       | a stolen token works for weeks                | too much exposure for intimate data |
| One role for every client                          | simple consent                                                   | a content agent could read health             | breaks the slice model              |

## Consequences

- Role enforcement lives in one policy function in `libs/core`, used by every tool.
- Auth tests cover PKCE failure, wrong resource, expiry, rotation, reuse and revocation.
- A change to grants or tokens is 🔴 and needs an ADR.

## Revisit when

- A client cannot do PKCE S256, or finer scopes than roles are needed.
