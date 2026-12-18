# Tester briefing: vision failures

Start from the red commit `cfd1562`, then the implementation commit on `fix/vision-failures`.

- Run the unit suites in `libs/core`, `libs/media-preparer`, `apps/media-container`, `tools/cli` and the server's `media-extraction` and `media-vision` files.
- Check the seam behaviour in `libs/core/src/media-tiling.test.ts`: a seam is exact; a fuzzy match is not expected.
- The real-model results are in `test-plan.md`. Do not run Workers AI calls beyond the budget in `AGENTS.md`.
- Isolation: the retry tool and the extraction runner act on one owner's Durable Object only; check that a second owner's jobs are unchanged after `extraction_retry_failed`.
