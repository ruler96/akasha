# Test plan: Per-user language and timezone

Every checkbox states the input and the exact expected outcome. A ticked box carries evidence after `— evidence:` (commit hash, log path, counts).

## The failing test first

- [ ] `libs/core/src/locale.test.ts::parseBrowserLocale` — input: `''`; expected: `{ locale: 'en-US', source: 'fallback' }`
- [ ] `libs/core/src/locale.test.ts::parseBrowserLocale` — input: `'not a tag!'`; expected: `{ locale: 'en-US', source: 'fallback' }`
- [ ] `tools/architecture/test/architecture.test.ts` (locale rule) — input: `const label = 'UTC';` in `apps/server/src/planted.ts`; expected: one `locale` violation
- [ ] Confirmed it fails for the right reason: the parser and the rule do not exist yet, so the test fails on the missing export, not on a bad assertion.

## Unit

- [ ] `parseBrowserTimeZone` — input: `'America/Sao_Paulo'`; expected: `{ timeZone: 'America/Sao_Paulo', source: 'browser' }`
- [ ] `parseBrowserTimeZone` — input: `'Mars/Olympus'`; expected: `{ timeZone: 'UTC', source: 'fallback' }`
- [ ] `parseBrowserLocale` — input: `'pt-br'`; expected: canonical `'pt-BR'`, source `browser`
- [ ] Edge: a candidate that is a non-string (`undefined`, number) — input: `undefined`; expected: fallback, no exception
- [ ] `dayOf` — input: instant `2026-12-31T23:30:00Z` with `Asia/Tokyo`; expected: `2027-01-01`
- [ ] `dayOf` — input: the same instant with `America/Sao_Paulo`; expected: `2026-12-31`
- [ ] `dayOf` across DST — input: a day in `America/New_York` on the spring-forward date; expected: a 23-hour day, the same date string
- [ ] `addDays` — input: `2026-02-28` plus 1 with `Europe/Lisbon`; expected: `2026-03-01`
- [ ] Edge: a `UserLocale` whose `timeZoneSource` is `unset` — input: the value; expected: `LocaleUnset` outcome, not a default
- [ ] Edge: the overdue window at a zone boundary — input: now at local midnight in `Pacific/Auckland`; expected: window starts on the local date
- [ ] Caps: a spend recorded at `2026-12-31T23:30:00Z` — input: `Europe/Lisbon` user; expected: counted on the UTC day `2026-12-31`, displayed reset at the next Lisbon midnight
- [ ] Language: `en-US` user — input: verification request; expected: English Jev text, `usedLocale: 'en-US'`
- [ ] Language: a locale with no Jev text — input: `fr-FR`; expected: `usedLocale: 'en-US'`, `reason: 'no-text-for-locale'`, recorded on the Jev record

## Request level (the Worker, over HTTP or MCP)

- [ ] Acceptance page registration — steps: POST the passkey registration with `locale: 'en-US'` and `timeZone: 'Europe/Lisbon'`; expected: the owner row has both values and `source: browser`
- [ ] Acceptance page with garbage candidates — steps: POST `locale: '??'` and `timeZone: 'Nowhere'`; expected: `source: fallback` on both, registration succeeds
- [ ] Sign-in page for an `unset` user — steps: GET the page, then confirm; expected: stored values and `source: browser` after confirmation; `unset` before
- [ ] `set_user_locale` — steps: owner calls it with `locale: 'pt-BR'`; expected: caller's row updated, another owner's row unchanged
- [ ] Isolation: owner A tries to read owner B's locale by id; expected: the same answer as a missing user
- [ ] Replay: an invite accepted twice with different candidates; expected: the first candidates are kept, the second is refused

## Gate

- [ ] `UTC` literal in `libs/core/src/text.ts` (outside the locale module) — expected: one `locale` violation, allow-list unchanged
- [ ] `toLocaleString()` with no argument in `apps/server/src/*.ts` — expected: one `locale` violation
- [ ] `new Intl.DateTimeFormat('en')` in the locale module — expected: no violation

## E2E (real browser)

- [ ] Browser context with `locale: 'en-US'` and `timezoneId: 'Europe/Lisbon'` accepts an invite — steps: open the invite, complete the passkey; expected: the stored values match the browser
- [ ] Browser context with no timezone override — expected: the stored value matches the runner's timezone, not UTC unless the runner is UTC

## Edge cases found during execution

Empty on purpose. The tester adds one checkbox per new case (input, exact expected outcome) and a regression test for each.

## Adversarial review

The reviewer picks the three claims most likely to be wrong and tries to refute each. Suggested claims: (1) no code path reads a locale without a `UserLocale` argument; (2) no `unset` value reaches a prompt; (3) the cap count is the same before and after the display change.
