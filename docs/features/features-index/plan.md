# Plan: The features index merges by union and is checked

**Spec:** spec.md
**Tier:** 🟢
**Seam:** `tools/docs-check/src` (the docs checks) and the root `.gitattributes`.
**Assumptions (decided, owner can override):**

- Union merge keeps both rows and does not sort them; order stays a human rule.
- The check reads only the link target of each row (`<folder>/spec.md`), not the table cells.

## File map

| Group | Paths owned                                                                                                                              |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| G1    | `.gitattributes`                                                                                                                         |
| G2    | `tools/docs-check/src/feature-index.ts`, `tools/docs-check/src/feature-index.test.ts`, `tools/docs-check/src/constants.ts`               |
| G3    | `docs/features/README.md`, `docs/features/features-index/*`                                                                              |

## Sequencing

G1 and G2 are independent. G3 waits for G2, because the index row for `core-storage-port` is the case the check exposes.

## Steps

### G1

- [x] **Step 1:** Add `.gitattributes` with `docs/features/README.md merge=union`; prove in a scratch repo that two rows merge with no conflict and a control without the attribute conflicts.

### G2

- [x] **Step 2:** Failing tests for the index check first (a duplicate row, a missing folder, a folder with no row, and the repository check), then the module that passes them.

### G3

- [x] **Step 3:** Add the `core-storage-port` row, which had none on main, and this folder with its row.

## Failure modes

| Step | What breaks                                                        | How I notice (the concrete signal)                         | How I back out                                |
| ---- | ------------------------------------------------------------------ | ---------------------------------------------------------- | --------------------------------------------- |
| 1    | The union driver is not applied and rows still conflict            | A merge of two row-adding branches reports a conflict      | Remove the line from `.gitattributes`         |
| 2    | The check flags a folder that is valid (e.g. `_template`)          | `pnpm docs:check` fails on the repository test              | Exclude the folder name in `feature-index.ts` |
| 3    | A row is added under a folder name that does not match its folder | The repository test reports `index row <name> has no folder` | Correct the link target                       |

**Steps with no backout:** none

## Z. Prove and ship

- [ ] **Tester run:** a fresh tester executes `test-plan.md`.
- [ ] **Reviewer:** a fresh review of the union driver claim and the check's exclusions.
- [ ] **/open-pr:** gates passed, PR opened (#299).
