# A stub passed over Durable Object RPC is disposed when the call returns, so a streamed response outlives it

- Date: 2026-12-17
- Inspired by: the end-to-end run of `set_connection_boxes` on a real `workerd`
- Revisited: 2026-12-17 - found and fixed

## Signal

A tool that calls the connection capability after a few awaits answers `RPC stub used after being disposed`, while the same tool passes in the Workers Vitest suite. `connection_setup` and `set_connection_boxes` with mode `all` work; `set_connection_boxes` with boxes fails.

## Cause

`serveMcp` receives the capability stubs as parameters and returns the MCP response while its body still streams. workerd disposes parameter stubs when the call returns, so a tool that runs after that point calls a dead stub. The test runtime does not model the disposal.

## Do

Read the whole response before `serveMcp` returns, so every tool finishes while its stubs are alive. Prove a change to this path with `pnpm e2e`, never with the Vitest suite alone.

## Anchor

`apps/server/src/brain-store.ts`, `tools/e2e/src/flows.e2e.test.ts`
