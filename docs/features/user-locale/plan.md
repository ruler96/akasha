# Plan: Per-user language and timezone

**Spec:** spec.md
**Tier:** 🔴
**Seam:** the directory record and passkey registration (where the values are captured), the request context (where they are read), `libs/core` day math and the spend ledger (where time is computed), and the prompt and Jev call sites (where language is used).
**Assumptions (decided, owner can override):**

- The browser is the source of truth; the fallback is `en-US` and `UTC`, recorded as `source: fallback`.
- Stored instants stay UTC; day math and display take the user's `timeZone`.
- The spend cap stays on the UTC day (ADR 0032); only the displayed reset moves.
- The owner's values are set explicitly by the owner before the reading code is deployed.
- Protocol text stays English (open question 1 in the spec).

## Sequencing: the owner's values come first

The owner has no captured value today. The reading code switches the verification language from the deployment variable to the user's value, so the owner's values must already be stored when that code deploys. The order is:

1. Docs (this PR).
2. The locale module and the gate rule, with red fixtures.
3. The directory columns and the migration (values start `unset`).
4. Capture on the invite acceptance page, on the passkey sign-in page for `unset` users, and the `set_user_locale` owner tool.
5. The owner sets `pt-BR` and `America/Sao_Paulo` with `set_user_locale` on production, explicitly, after step 4 is deployed and before step 6 is deployed. Team-lead does this step; no code does it.
6. Day math, then caps and display, then language (prompts and Jev), then output strings.

Steps 2 to 4 change no behavior for an existing user, because nothing reads the new values yet.

## File map

| Group | Paths owned | Developer sub-agent |
| ----- | ----------- | ------------------- |
| G1 | `libs/core/src/locale.ts`, `libs/core/src/locale.test.ts`, `tools/architecture/src/rules.ts`, `tools/architecture/test/architecture.test.ts`, `AGENTS.md` | `developer-1` |
| G2 | `apps/server/migrations/*locale*`, `apps/server/src/directory.ts`, `apps/server/src/authorization.ts`, `apps/server/src/token-props.ts` | `developer-2` |
| G3 | the acceptance page and passkey registration under `apps/server/src`, `apps/server/src/owner-tools*.ts` (`set_user_locale`) | `developer-3` |
| G4 | `libs/core/src/graph-queries.ts`, `libs/core/src/text.ts` (day functions), `apps/server/src/time.ts`, `apps/server/src/harness-tools.ts`, `apps/server/src/read-tools.ts` | `developer-4` |
| G5 | `libs/core/src/spend-ledger.ts`, `apps/server/src/media-extraction-runner.ts` (display only) | `developer-5` |
| G6 | `libs/jev-client/src/jev-texts.ts`, `apps/server/src/constants.ts` (prompts moved to `*.prompt.ts`), `libs/edge-extractor-openrouter/src/edge-prompt.ts` | `developer-6` |
| G7 | output strings: `apps/server/src/authorization.ts` consent page, `apps/server/src/responses.ts`, refusal and error messages | `developer-7` |

## Steps

Author this list with every box empty. A sub-agent ticks its own line. A wrong step is struck through with the reason, not deleted.

### G1 (locale module and gate)

- [ ] **Step 1:** red fixtures: the parser returns `source: fallback` for an empty and an invalid tag; the gate flags `'UTC'` and `toLocaleString()` outside the locale module. Then the module and the rule.

### G2 (storage)

- [ ] **Step 2:** red test: a new owner has `unset` sources and no values; migration adds the four columns without a default value. Then the migration and the directory mapping.

### G3 (capture)

- [ ] **Step 3:** red request test: the acceptance page's candidates are stored with `source: browser`; an invalid candidate is stored as `fallback`. Then the registration change.
- [ ] **Step 4:** red test: the sign-in page asks an `unset` user and stores the confirmed values; `set_user_locale` changes only the caller's values. Then the page and the tool.

### G4 (day math)

- [ ] **Step 5:** red unit tests: `dayOf(instant, timeZone)` for 23:30 UTC on the 31st is the 31st in `America/Sao_Paulo` and the 1st in `Asia/Tokyo`. Then the signature change for every caller.

### G5 (caps)

- [ ] **Step 6:** red test: the cap still counts the UTC day; the reset shown to a `Europe/Lisbon` user is the next local midnight. Then the display change.

### G6 (language)

- [ ] **Step 7:** red test: a user with `en-US` gets the English Jev texts; a language with no text gets `en-US` and `reason: no-text-for-locale`. Then the selection and the `*.prompt.ts` moves.

### G7 (output)

- [ ] **Step 8:** red test: the consent page and the refusal messages render in the user's language where a translation exists, and in English with a recorded reason where it does not. Then the change.

## Failure modes

- Reading code deployed before the owner's values are set: the owner's verification language flips. Prevented by the sequencing above.
- A migration that writes a default value instead of `unset`: a silent default. Prevented by the red test in step 2.
- A day function that still defaults to UTC: a silent UTC. Prevented by the gate and the required parameter.
- Caps reset in the wrong zone: a user can spend twice in one UTC day. Prevented by keeping the cap on the UTC day (ADR 0038).
- Tests that assume UTC pass for the wrong reason. Prevented by running the day tests in `America/Sao_Paulo` and `Asia/Tokyo` explicitly.
