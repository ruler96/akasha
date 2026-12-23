# The features index merges by union and is checked

**Status:** In review
**Tier:** 🟢 (docs tooling only; no runtime, owner, storage or auth change)
**Owner approval:** not required
**ADRs:** none
**Not changing:** the feature folders themselves, the order of the index rows, and what the other docs checks cover.

## Problem

Every feature adds its row at the end of `docs/features/README.md`, so two open branches conflict on the same line. Resolving those conflicts by hand has been most of the merge work in the queue. A union merge keeps both rows, but it can also leave a row duplicated, and nothing checks the index: `pnpm docs:check` never reads it.

## Goals

- Two branches that each add a row merge without a conflict.
- `pnpm docs:check` fails when a feature folder has no row, has two or more rows, or a row points at a folder that does not exist.

## Non-goals

- Enforcing the order of rows. The index says rows follow ship date, and the check does not police it.
- Changing the format of the rows.

## Design

- `.gitattributes` sets `docs/features/README.md merge=union`.
- `tools/docs-check/src/feature-index.ts` reads the folder each row links to and compares it with the feature folders on disk. It excludes `_template`.
- `pnpm docs:check` runs the comparison against the real repository through `feature-index.test.ts`.

## Failure handling

A duplicated or dangling row fails `pnpm docs:check` with the folder name and the row count, so the fix is visible in CI.
