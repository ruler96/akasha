# An empty generated block passes the staleness check, because its pattern needed a line of body

- Date: 2026-12-18
- Inspired by: the docs freshness harness, first run of `pnpm docs:generate` on the README markers
- Revisited: 2026-12-18 - first recorded

## Signal

A block that was just opened and closed, with nothing between the markers, was neither rewritten by `pnpm docs:generate` nor reported by `pnpm docs:check`. The test that should fail for it passed, because it only compared the blocks the pattern found.

## Cause

The marker pattern required a newline and at least one character of body before the closing marker. A block with an empty body did not match, so it was invisible to both the generator and the check.

## Do

Match the body lazily with `[\s\S]*?` up to the closing marker, so an empty body is a match too. Keep a unit test that regenerates an empty block (`src/markers.test.ts`), and make any check that counts blocks compare the count against the markers found in the file.

## Anchor

- `tools/docs-check/src/markers.ts` (`BLOCK_PATTERN`)
- `tools/docs-check/src/markers.test.ts`
