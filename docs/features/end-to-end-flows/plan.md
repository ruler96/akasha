# End-to-end flows: plan

- [x] `tools/e2e` package: server, invite, MCP client, browser, OAuth and CLI helpers.
- [x] Flows 1, 2, 3 and 6 in `flows.e2e.test.ts`, flow 4 behind macOS, flow 5 in `plugin.e2e.test.ts`.
- [x] CLI environment overrides for the Keychain service and the open program, test first.
- [x] Fixes for the three findings, test first.
- [x] Root `pnpm e2e`, the gate row, the layout line and the runbook.

## Failure modes

| Step | What breaks | Signal | Back out |
| ---- | ----------- | ------ | -------- |
| Buffer the MCP response | A very large tool answer is held in memory | The export budget caps a page at 512 KiB | Revert the one line in `serveMcp` |
| CLI overrides | A hostile environment redirects the Keychain service | Only the process owner sets its own environment | Remove the two variables |
