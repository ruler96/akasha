# 0034. The Chrome extension is removed; the MCP route refuses every extension origin

- Status: Accepted
- Date: 2026-12-22
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [ADR 0005](0005-invite-only-sign-up-with-passkeys-and-no-email.md) (sign-in with passkeys on the browser the owner already uses), [ADR 0006](0006-oauth-2-1-with-pkce-resource-binding-and-rotating-tokens.md) (the OAuth client every AI app uses)

## Context

A Chrome extension that remembered selected text in a picked box was added in the pull request that merged as `6a450a2`. It needed `TRUSTED_EXTENSION_IDS` so the MCP endpoint would accept a `chrome-extension://` origin, a dedicated origin check in the Durable Object, a build step and a separate end-to-end flow. No decision record was written for it.

The owner does not use the extension. His focus is the AIs connected through MCP, which do not send a `chrome-extension://` origin.

## Decision

1. **The extension is removed** from the repository: its app, its end-to-end flow, its CI browser step and its entries in the lockfile and docs. The code stays recoverable from git history at `6a450a2`.
2. **The MCP route refuses every `chrome-extension://` origin with 403**, with no list of trusted IDs. The Durable Object checks the origin first, and the MCP handler's own origin check (default: localhost and the server's own host) refuses the same requests if the first check is ever bypassed.
3. **`TRUSTED_EXTENSION_IDS` is gone** from the Worker bindings, the wrangler files and the server README.
4. The consent and approval pages keep the label "name declared by the app" and the `registerClient` client name parameter. Both were introduced with the extension, but they describe any client that registers itself, so they stay.

## Alternatives considered

| Option | Pros | Cons | Why not |
| ------ | ---- | ---- | ------- |
| Keep the extension with an empty trusted list | Nothing to build or delete | Dead code in the server, a build and an e2e run that nobody uses | The owner will not use it |
| Keep the extension and trust its ID in production | The extension works | Widens the origin surface of the MCP route for one client | No use case remains |

## Consequences

- The MCP route accepts only the origins its clients really send, and any extension origin is refused.
- Restoring the extension means reverting the removal from `6a450a2` and adding a new decision record that trusts its ID.
- The end-to-end flows no longer build or open an extension.

## Evidence

- The removal changes no OAuth, consent or box behaviour; the existing OAuth and MCP tests stay green.
- The new server tests refuse a `chrome-extension://` origin at the route and at the handler, with a valid token.

## Revisit when

- The owner asks for a browser client again.
