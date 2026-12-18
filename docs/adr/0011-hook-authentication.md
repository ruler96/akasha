# 0011. Hook authentication: a loopback OAuth client with the refresh token in the macOS Keychain

- Status: Accepted
- Date: 2026-12-17
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [the client harness design](../features/client-harness/spec.md), [ADR 0006](0006-oauth-2-1-with-pkce-resource-binding-and-rotating-tokens.md), [ADR 0009](0009-per-connection-box-selection-and-passkey-approval-for-restricted-boxes.md)

## Context

The Claude Code plugin wants hooks that call akasha without the model deciding to: a `UserPromptSubmit` recall and, later, a capture at stop. A hook is a process Claude Code starts outside the MCP client. It cannot reuse the OAuth token Claude Code holds for the MCP connection, and a token written to a plugin file, an environment variable or the repository would break the rule that no token lives on disk in the clear. Access tokens last 15 minutes and refresh tokens rotate on every use, so a static token is not an option either.

## Decision

- **Until this is implemented, hooks only inject instructions.** The `SessionStart` hook of the plugin prints a fixed instruction asking the model to call `brief` through its own MCP connection. It reads no token, writes none and makes no network call. A `UserPromptSubmit` recall hook is not shipped.
- **A loopback OAuth CLI client.** A small CLI in `tools/` registers as an OAuth client of akasha, signs in through the browser with the owner's passkey (authorization code with PKCE S256 and a loopback redirect, like Claude Code itself), asks for a role the owner chooses (read-only roles for recall), and gets its own grant. It is a connection like any other: it appears in `list_connections`, answers the box question, and `revoke_connection` cuts it off.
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

## As built

- `akasha login [--url <address>]` registers a public client (`/register`, name `akasha CLI`, `token_endpoint_auth_method: none`) with the redirect `http://127.0.0.1:<free port>/callback`, opens the browser at `/authorize` (PKCE S256, `resource` `<address>/mcp`, a random `state`), waits on a one-shot loopback server that refuses a wrong `state` and gives up after five minutes, and exchanges the code. The person chooses the role on the passkey page; the CLI does not pick it. The address must be https unless it is a loopback address.
- The Keychain item is service `akasha`, account `<host>`, and holds `{ url, clientId, refreshToken }`. It is written through the standard input of `/usr/bin/security -i` with the value as hexadecimal data (`-X`), so no token appears in a process argument list; it is read with `find-generic-password -w` and deleted by `akasha logout`. The access token lives in memory only. Outside macOS, `login` refuses and points at `AKASHA_URL` and `AKASHA_TOKEN`, which stay as the path for CI and tests.
- The session refreshes when it opens and again a minute before the access token expires, and once on a 401. Concurrent calls share one refresh, and concurrent processes share one lock file (`~/.config/akasha/session.lock`, exclusive create, taken over when stale) around the Keychain read, the refresh and the Keychain write, so the second process refreshes with the token the first one stored; a second use of a rotated token would revoke the grant. The new refresh token is written to the Keychain before the old one is dropped; if that write fails the command stops.
- `akasha whoami` calls `status`; `akasha setup` installs the Claude Code plugin (`claude plugin marketplace add`, `claude plugin install akasha@akasha`, or prints the commands when not interactive or when `claude` is missing), signs in when the Keychain has no item, and proves it with `whoami`. Running it again changes nothing.
- The hook that calls the CLI is still to come; the `SessionStart` hook stays instruction-only until then.

## Evidence

The unit tests of `tools/cli` cover the code challenge, the callback server, the token exchange, both refresh paths, the rotation order, the Keychain command lines and `setup`; `apps/server/test/cli-session.test.ts` runs the same session module against the worker with a passkey sign-in and a rotating refresh token.

## Revisit when

- Claude Code lets a hook read the MCP connection token, or offers an MCP call from a hook.
- The CLI is built and the Keychain item layout is fixed.

## Amendment 2026-12-17: atomic lock takeover and a timeout per attempt

- A stale session lock is taken over by renaming it to a unique tombstone and deleting that, instead of checking and then removing it. Rename is atomic, so of several processes that saw the same stale lock only one moves it; the others find it missing and retry the exclusive create.
- Amended 2026-12-17: the tombstone rename put a fresh lock back non-atomically, and a third process could create its own in that gap, so two held it. A takeover now runs under a guard file created exclusively, removes the lock only if it still holds the stale token it checked, and a guard older than the stale window is removed by the next contender.
- The request timeout is created for every attempt of a rate-limited call, not once per call, so a long `Retry-After` wait does not leave the next attempt with an expired signal. Callers pass `timeoutMilliseconds` and `withRateLimitRetry` builds a fresh signal each time.
- Evidence: `tools/cli/src/session-lock.test.ts` (concurrent takeovers keep one holder), `tools/cli/src/retry-fetcher.test.ts`.

## Amendment 2026-12-18: a live lock holder is never taken over

- The lock holder touches the lock file every third of the stale window (`SESSION_LOCK_HEARTBEATS_PER_STALE_WINDOW`), so a lock is stale only when its holder has stopped. Before this, a holder that ran longer than the 30 second stale window, such as a refresh waiting on a slow token request, was taken over by a second process, and both then rotated the same refresh token.
- The lock timeout is 180 seconds, above two token requests, so a waiter does not give up while a holder retries a lost response.
- A takeover checks the holder again under its guard, so a lock renewed in the meantime is kept. A heartbeat that fails makes the command fail after its work, because another process may take the lock.
- A token request times out after 45 seconds (sent with its own timeout, so the retry fetcher rebuilds the signal for each attempt) and is retried once with the same refresh token. The retry is the only extra request. If the first request was delivered, the server's reuse rule refuses the retry and revokes the grant, so the CLI tells the user to run `akasha login`.
- Every refresh attempt is logged to `~/.config/akasha/session.log` (mode 600) without token material, and `akasha whoami --verbose` prints its last 20 lines.
- Evidence: `tools/cli/src/session-lock.test.ts` (a live holder past the stale window is not taken over), `tools/cli/src/session.test.ts` (lost response retried once), `tools/cli/src/session-log.test.ts`.
