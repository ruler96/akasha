# End-to-end flows

**Status:** Shipped 2026-12-17
**Tier:** 🟡
**Owner approval:** approved 2026-12-17
**ADRs:** [0009](../../adr/0009-per-connection-box-selection-and-passkey-approval-for-restricted-boxes.md), [0011](../../adr/0011-hook-authentication.md)
**Not changing:** the server contract, the OAuth flow and the role policy

## Problem

The unit and request-level tests run inside one Workers test runtime. Nothing proved the flows in a real browser with a passkey, a real `workerd` and the real command line.

## Goals

- One repeatable `pnpm e2e` over a throwaway server on free ports picked per run: invite and passkey, OAuth with PKCE, the box question, selection and approval, restricted box reading, `akasha login` through the browser with a test Keychain service, and the plugin files and hook.

## Non-goals

- Cloudflare, `.env` edits and real data. Running it in `pnpm verify`.

## Design

`tools/e2e` starts `wrangler dev --local` on a free server port and a free inspector port, both picked per run, with a persist directory, drives Chrome through Playwright with a CDP virtual authenticator, calls the MCP tools over HTTP and spawns the CLI with `AKASHA_KEYCHAIN_SERVICE` and `AKASHA_OPEN_PROGRAM` so the owner's Keychain item and default browser are never used. The browser gets a fresh `cf-connecting-ip` per page so the per-address limiters of one run never trip.

### Failure handling

A server that does not answer in time, a port already served and a CLI that exits before asking for the browser fail the run with the cause; teardown always stops the process group and removes the temporary folder and Keychain service.

## Findings

- `serveMcp` returned a streaming response across Durable Object RPC, so the connection capability stub was disposed before a slow tool used it; `set_connection_boxes` with boxes failed with `RPC stub used after being disposed`. The response is now read whole before it returns.
- The plugin hook command did not quote `${CLAUDE_PLUGIN_ROOT}`; a path with a space split it.
- The session lock let two concurrent takeovers of a stale lock both hold it.

## Test strategy summary

See [test-plan.md](test-plan.md).
