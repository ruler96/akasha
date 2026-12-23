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

- [x] Two branches each append a row at the end of the README, then merge — expected: exit 0, both rows kept. — evidence: scratch repo under the scratchpad, `git merge` exit 0 with both rows.
- [x] Control: the same merge without `.gitattributes` — expected: a conflict on the row line. — evidence: scratch repo exit 1, `CONFLICT (content)`.

## Edge cases found during execution

Empty on purpose.

## Adversarial review

- [ ] Claim 1: the union driver keeps both rows on every merge — attack: a merge where one side edits an existing row; result: pending
- [ ] Claim 2: the check excludes `_template` and nothing else — attack: add a non-feature directory; result: pending review

## Coverage honesty

- Order of rows is not checked, by design.
- The check reads link targets only; a row whose table cells are malformed is not caught.
- `pnpm docs:check` runs on the branch; the full CI gate runs on the PR.
