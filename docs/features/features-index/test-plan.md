# Test plan: The features index merges by union and is checked

Every checkbox states the input and the exact expected outcome. A ticked box carries evidence after `— evidence:`.

## The failing test first

- [x] `tools/docs-check/src/feature-index.test.ts` — input: a folder listed twice, a row with no folder, a folder with no row, and the repository; expected: each reported with its name. — evidence: before `feature-index.ts` existed, the file failed with `Cannot find module './feature-index'`; after it existed, the repository case failed on `core-storage-port has 0 index rows, expected 1`.

## Unit

- [x] `feature-index.test.ts` — "reads the folder of each row and skips the other lines" — input: two feature rows and the header; expected: `['alpha', 'beta']`. — evidence: 6/6 passing.
- [x] `feature-index.test.ts` — "passes when each folder has exactly one row" — expected: no problems. — evidence: 6/6 passing.
- [x] `feature-index.test.ts` — "reports a folder listed twice" — input: `alpha` twice; expected: `alpha has 2 index rows, expected 1`. — evidence: 6/6 passing.
- [x] `feature-index.test.ts` — "reports a row whose folder is missing" — input: row `gamma` with no folder; expected: `index row gamma has no folder`. — evidence: 6/6 passing.
- [x] `feature-index.test.ts` — "reports a folder with no row" — input: folder `beta` with no row; expected: `beta has 0 index rows, expected 1`. — evidence: 6/6 passing.
- [x] `feature-index.test.ts` — repository check — input: the real `docs/features` folders and README; expected: no problems. — evidence: passes after the `core-storage-port` row is added.

## Merge behaviour

- [x] Two branches each append a row at the end of the README, then merge — expected: exit 0, both rows kept. — evidence: scratch repo under the scratchpad, `git merge` exit 0 with both rows (see Case 4 for the same result on the real repository).
- [x] Control: the same merge without `.gitattributes` — expected: a conflict on the row line. — evidence: scratch repo exit 1, `CONFLICT (content)`.

## Run for real: `pnpm docs:check` on the repository

Each case is a temporary branch off this branch, merged with `git merge` (union driver active), then `pnpm docs:check` on the merged tree. The temporary branches were deleted afterwards.

- [x] Case 1: two branches add a row for the same new folder `alpha`, with different wording, and merge — expected: union keeps both rows; `docs:check` fails naming `alpha`. — evidence: merge exit 0, rows `Alpha delivers | Draft` and `Alpha, worded differently | Building` both kept; `docs:check` `FAIL ... "alpha has 2 index rows, expected 1"`, `Tests 1 failed | 103 passed (104)`.
- [x] Case 1b: two branches add the identical row for `alpha` and merge — expected: git merges identical additions into one row, so `docs:check` passes on that tree. — evidence: merge exit 0, one `Alpha delivers | Draft` row. Duplicates under union come from differing wording, not identical lines; the check still guards the differing case in case 1.
- [x] Case 2: a folder `orphan` with a `spec.md` and no row — expected: `docs:check` fails. — evidence: `FAIL ... "orphan has 0 index rows, expected 1"`, `Tests 1 failed | 103 passed (104)`.
- [x] Case 3: a row `[Ghost](ghost/spec.md)` with no `ghost` folder — expected: `docs:check` fails. — evidence: `FAIL ... "index row ghost has no folder"`; the existing internal-links test also fails on `docs/features/README.md -> ghost/spec.md`, so two tests fail.
- [x] Case 4: two branches add different rows for different folders `alpha` and `beta` and merge — expected: union keeps both rows; `docs:check` passes. — evidence: merge exit 0, both rows kept; `docs:check` `Tests 104 passed (104)`, `DOCS_EXIT 0`.

## Edge cases found during execution

Empty on purpose.

## Adversarial review

- [ ] Claim 1: the union driver keeps both rows on every merge — attack: a merge where one side edits an existing row; result: pending
- [ ] Claim 2: the check excludes `_template` and nothing else — attack: add a non-feature directory; result: pending review

## Coverage honesty

- Order of rows is not checked, by design.
- The check reads link targets only; a row whose table cells are malformed is not caught.
- `pnpm docs:check` runs on the branch; the full CI gate runs on the PR.
