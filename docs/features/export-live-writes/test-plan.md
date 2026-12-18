# Test plan: export of a live brain

Executed by the tests named here, in the order of the red commit. Each box names the test that proves it.

- [ ] Core: a row written after the first page is not in the rest of the export, and the rest with the first page equals the whole export: `libs/core/test/export-records.test.ts` "keep out the records written after the first page, so the counts still hold"
- [ ] Core: the existing cursor, byte budget and forgotten-record tests still pass: same file
- [ ] Server: a brain written to between two pages exports the first page's totals, through the tool: `apps/server/test/export-records.test.ts` "exports the brain as of the first page while it keeps being written to"
- [ ] Server: restore and import round trips still pass: `apps/server/test/restore-roundtrip.test.ts`, `apps/server/test/import-roundtrip.test.ts`
- [ ] CLI: a failed page keeps the pages received and a re-run continues from the last cursor, with the same files at the end: `tools/cli/src/export-command.test.ts` "keeps every page it received on disk and resumes from the last one after a failed page"
- [ ] CLI: a count mismatch leaves nothing behind: "leaves nothing behind when the server announces more records than it sends"
- [ ] CLI: a refused media hash leaves only the validated pages in the partial file: "refuses a media hash that is not a sha256 before building a path from it"
- [ ] Timing: 218,035 records take 225 pages at 1000, against 2,181 at 100 before, measured in process; recorded in ADR 0025
