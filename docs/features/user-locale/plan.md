# Plan: Per-user language and timezone

**Spec:** spec.md
**Tier:** 🔴
**Seam:** the directory record and passkey registration (where values are captured), the request context (where they are read), `libs/core` day math and the spend ledger (where time is computed), and the prompt, Jev and page call sites (where language is used).
**Assumptions (decided, owner approved 2026-12-22):**

- The browser is the source of truth; fallback is `en-US` and `UTC`, stored as `source: fallback`; the owner's values are `source: owner_set`.
- Stored instants stay UTC; day math and display take the user's `timeZone`.
- Caps are per owner, keyed on the owner's local day; the deployment-wide operator ceiling stays on the UTC day. ADR 0038 supersedes the owner part of ADR 0032 explicitly.
- Members are `owners` rows and get the same four columns (migration 0004).
- Protocol text stays English.

## PR split (L1 to L7, in dependency order)

| PR | Scope | Depends on |
| -- | ----- | ---------- |
| L1 | Docs: spec, plan, test plan, ADR 0038 (this PR) | none |
| L2 | `libs/core/src/locale.ts` (constants, `LocaleSource`, parsers, `UserLocale`), the `locale` gate rule with red fixtures, AGENTS.md | L1 |
| L3 | Directory columns and backfill to fallback; capture on the invite acceptance page and passkey sign-in; `set_user_locale` owner tool | L2 |
| L4 | Day math takes `timeZone`: `dayOf`, `todayIsoDate`, `addDays`, `subtractDays`, overdue window, brief, `open_commitments`; tests that assume UTC get explicit zones | L2 |
| L5 | Caps per owner on the owner's local day; UTC ledger rows stay readable; operator ceiling unchanged | L4 |
| L6 | Verification language, prompts (`*.prompt.ts`) and transcription language follow the user; `JEV_LANGUAGE` retired for verdicts | L3, owner values set |
| L7 | Output text: consent and invite pages, errors and refusals, CLI output, dates in tool results | L3, L4 |

## Sequencing: the owner's values come before L6

The owner has no value stored as `owner_set` until the owner sets one. L6 switches the verification language from `JEV_LANGUAGE` to the user's value, so the owner's values must be set first:

1. L1 (this docs PR) merges after owner review.
2. L2, then L3 deploy. Existing rows are backfilled with fallback values. Nothing reads the new values yet, so nothing changes for anyone.
3. The owner runs `set_user_locale` for `pt-BR` and `America/Sao_Paulo` on production, explicitly. Team-lead does this step; no code does it.
4. L4, L5 and L7 deploy. L6 merges only after step 3.

Until L6, `JEV_LANGUAGE` stays as it is.

## File map

| Group | Paths owned | Developer sub-agent |
| ----- | ----------- | ------------------- |
| L2 | `libs/core/src/locale.ts`, `libs/core/src/locale.test.ts`, `tools/architecture/src/rules.ts`, `tools/architecture/test/architecture.test.ts`, `AGENTS.md` | `developer-1` |
| L3 | `apps/server/migrations/0004_user_locale.sql`, `apps/server/src/directory.ts`, `apps/server/src/authorization.ts`, `apps/server/src/token-props.ts`, the acceptance and sign-in pages, `set_user_locale` in `apps/server/src/owner-tools*.ts` | `developer-2` |
| L4 | `libs/core/src/text.ts` (day functions), `libs/core/src/graph-queries.ts`, `apps/server/src/time.ts`, `apps/server/src/harness-tools.ts`, `apps/server/src/read-tools.ts` | `developer-3` |
| L5 | `libs/core/src/spend-ledger.ts`, `libs/core/src/media-extraction.ts`, `apps/server/src/media-extraction-runner.ts` | `developer-4` |
| L6 | `libs/jev-client/src/jev-texts.ts`, `apps/server/src/constants.ts` (prompts moved to `*.prompt.ts`), `libs/edge-extractor-openrouter/src/edge-prompt.ts`, `apps/server/src/jev-language.ts` | `developer-5` |
| L7 | consent page `apps/server/src/authorization.ts`, `apps/server/src/responses.ts`, refusal and error messages, CLI output under `tools/cli` | `developer-6` |

## Steps

Author this list with every box empty. A sub-agent ticks its own line. A wrong step is struck through with the reason, not deleted.

### L2 (locale module and gate)

- [ ] **Step 1:** red fixtures: `parseBrowserLocale('')` returns `{ locale: 'en-US', source: 'fallback' }`; the gate flags `'UTC'` and `toLocaleString()` outside the locale module. Then the module and the rule.

### L3 (storage and capture)

- [ ] **Step 2:** red test: the migration backfills every existing row with fallback values and `source: fallback`, and writes no other default. Then the migration and the directory mapping.
- [ ] **Step 3:** red request test: the acceptance candidates are stored with `source: browser`; invalid candidates are stored as `fallback`; a value with `source: owner_set` is not overwritten at sign-in. Then the registration and sign-in changes.
- [ ] **Step 4:** red test: `set_user_locale` changes only the caller's values and stores `owner_set`. Then the tool.

### L4 (day math)

- [ ] **Step 5:** red unit tests: `dayOf(instant, timeZone)` for 23:30 UTC on the 31st is the 31st in `America/Sao_Paulo` and the 1st in `Asia/Tokyo`. Then the signature change for every caller.

### L5 (caps)

- [ ] **Step 6:** red test: an owner's spend at 23:30 UTC on the 31st with `Europe/Lisbon` counts on the owner's local day; the operator ceiling still counts the UTC day; an old UTC-keyed row is still read. Then the change.

### L6 (language)

- [ ] **Step 7:** red test: an owner with `en-US` gets the English Jev texts; a language with no text gets `en-US` and `reason: no-text-for-locale`. Then the selection and the `*.prompt.ts` moves.

### L7 (output)

- [ ] **Step 8:** red test: the consent page and a refusal render in the user's language where a translation exists, and in English with a recorded reason where it does not; a protocol string is unchanged. Then the change.

## Failure modes

- L6 merged before the owner's values are set: the owner's verification language flips. Prevented by the sequencing above.
- A migration that writes a default value other than fallback: a silent default. Prevented by the red test in step 2.
- A day function that still defaults to UTC: a silent UTC. Prevented by the gate and the required parameter.
- Caps reset in the wrong zone: an owner can spend twice in one day, or the operator ceiling drifts. Prevented by keeping the operator ceiling on UTC and the owner cap on the owner's day, with the red test in step 6.
- Tests that assume UTC pass for the wrong reason. Prevented by running the day tests in `America/Sao_Paulo` and `Asia/Tokyo` explicitly.
