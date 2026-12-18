# Plan: export of a live brain

- [x] Red tests: core, server and CLI (commit `test(export): the export keeps out records written after its first page`)
- [x] `libs/core/src/export-records.ts`: marks in the cursor, bounded rows and counts, the count from the same join
- [x] `apps/server/src/constants.ts`: page limit 1000, cursor length 1024
- [x] `tools/cli/src/export-partial.ts`: partial file read, append and remove
- [x] `tools/cli/src/export-client.ts`: fetch the remaining pages through a callback, build the brain from the pages
- [x] `tools/cli/src/export-command.ts`: resume, count check and cleanup in `finally`
- [x] Docs: `docs/cli.md`, `docs/connect-your-ai.md`, ADR 0025 and its index row
- [ ] Gates: `bash scripts/verify.sh`, `pnpm docs:check`
- [ ] Review: code-review and security-review sub-agents on the final diff
- [ ] PR opened, CI green on the final head; not merged

| Step | What breaks | Signal | Back out |
| ---- | ----------- | ------ | -------- |
| Marks in the cursor | Old cursors refused | `Invalid export cursor` from a stale client | Re-run from the start |
| Page limit 1000 | Body over the MCP limit | Byte budget still caps pages at 512 KiB | Set the limit back to 200 |
| Partial file left behind | Plain-text records on disk | File in the parent directory after a successful run | Removed in `finally` after the fetch |
