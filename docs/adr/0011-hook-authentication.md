# 0011. Hook authentication: a loopback OAuth client with the refresh token in the macOS Keychain

- Status: Proposed
- Date: 2026-12-17
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [the client harness design](../features/client-harness/README.md), [ADR 0006](0006-oauth-2-1-with-pkce-resource-binding-and-rotating-tokens.md), [ADR 0009](0009-per-connection-box-selection-and-passkey-approval-for-restricted-boxes.md)

## Context

The Claude Code plugin wants hooks that call akasha without the model deciding to: a `UserPromptSubmit` recall and, later, a capture at stop. A hook is a process Claude Code starts outside the MCP client. It cannot reuse the OAuth token Claude Code holds for the MCP connection, and a token written to a plugin file, an environment variable or the repository would break the rule that no token lives on disk in the clear. Access tokens last 15 minutes and refresh tokens rotate on every use, so a static token is not an option either.

## Decision

- **Until this is implemented, hooks only inject instructions.** The `SessionStart` hook of the plugin prints a fixed instruction asking the model to call `brief` through its own MCP connection. It reads no token, writes none and makes no network call. A `UserPromptSubmit` recall hook is not shipped.
- **Later, a loopback OAuth CLI client.** A small CLI in `tools/` registers as an OAuth client of akasha, signs in through the browser with the owner's passkey (authorization code with PKCE S256 and a loopback redirect, like Claude Code itself), asks for a role the owner chooses (read-only roles for recall), and gets its own grant. It is a connection like any other: it appears in `list_connections`, answers the box question, and `revoke_connection` cuts it off.
- **The refresh token lives in the macOS Keychain**, under one item per akasha address, readable only by that CLI. The access token stays in memory for the one hook call. Nothing is written to the repository, the plugin directory, shell history or logs. Other platforms use their native secret store, or the hook stays instruction-only.
- **Hooks call the CLI, never the server directly.** The CLI refreshes (the refresh token rotates on every use and a reuse cuts the connection off), makes one bounded call, prints at most the recall limit, wraps it as untrusted, and prints nothing on timeout or failure.

## Alternatives considered

| Option | Pros | Cons | Why not |
| ------ | ---- | ---- | ------- |
| Hooks reuse the Claude Code MCP token | no second sign-in | Claude Code does not expose it to hooks | not possible |
| A long-lived hook token in a file or an environment variable | simplest | a secret on disk in the clear, no rotation | breaks the no-token-on-disk rule |
| A hook token in a plugin setting | one place | stored by the client as plain configuration | same exposure |
| Instruction-only hooks forever | no new secret | recall depends on the model obeying | kept as the interim, not the end state |
| Skills only, no hooks | nothing to authenticate | no prompt-time recall | weaker recall for the owner's daily use |

## Consequences

- The plugin ships safe now: its hook cannot leak a token because it never has one.
- Prompt-time recall waits for the CLI. Until then recall depends on the skill `akasha-recall` and the `brief` call at session start.
- The new client is one more grant to review and revoke, with its own role. Auth and storage change, so the implementation needs its own security review and a human checklist.

## Evidence

None yet: this ADR is a decision to build, not a measurement.

## Revisit when

- Claude Code lets a hook read the MCP connection token, or offers an MCP call from a hook.
- The CLI is built and the Keychain item layout is fixed.
