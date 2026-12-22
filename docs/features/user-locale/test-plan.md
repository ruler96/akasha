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
- [ ] Edge: a candidate that is not a string (`undefined`, a number) — input: `undefined`; expected: fallback, no exception
- [ ] `dayOf` — input: instant `2026-12-31T23:30:00Z` with `Asia/Tokyo`; expected: `2027-01-01`
- [ ] `dayOf` — input: the same instant with `America/Sao_Paulo`; expected: `2026-12-31`
- [ ] `dayOf` across DST — input: a day in `America/New_York` on the spring-forward date; expected: a 23-hour day, the same date string
- [ ] `addDays` — input: `2026-02-28` plus 1 with `Europe/Lisbon`; expected: `2026-03-01`
- [ ] `LocaleSource` — input: a stored value with `source: owner_set`; a browser candidate arrives at sign-in; expected: the stored value is unchanged
- [ ] Edge: a stored value that does not parse — input: `time_zone = 'Mars/Olympus'` in the row; expected: a hard read error, not a default
- [ ] Caps: an owner's spend at `2026-12-31T23:30:00Z` with `Europe/Lisbon` — expected: counted on the owner's local day `2027-01-01`; the operator ceiling counts `2026-12-31` (UTC)
- [ ] Caps: an old ledger row keyed by UTC day — expected: still read and summed in the cap check
- [ ] Language: owner with `en-US` — input: verification request; expected: English Jev text, `usedLocale: 'en-US'`
- [ ] Language: a locale with no Jev text — input: `fr-FR`; expected: `usedLocale: 'en-US'`, `reason: 'no-text-for-locale'`, recorded on the Jev record

## Request level (the Worker, over HTTP or MCP)

- [ ] Acceptance page registration — steps: POST the passkey registration with `locale: 'en-US'` and `timeZone: 'Europe/Lisbon'`; expected: the owner row has both values and `source: browser`
- [ ] Acceptance page with invalid candidates — steps: POST `locale: '??'` and `timeZone: 'Nowhere'`; expected: `source: fallback` on both, registration succeeds
- [ ] Migration `0004_user_locale.sql` — steps: apply it to a database with existing owners and members; expected: every row has `en-US`, `UTC`, both sources `fallback`, and no row has a `NULL` value afterwards
- [ ] Member row — steps: an invite with no owner accepts with `locale: 'en-US'`; expected: a new `owners` row with `source: browser`
- [ ] Sign-in with `owner_set` — steps: owner set `pt-BR` by `set_user_locale`, then signs in with a browser that sends `en-US`; expected: `pt-BR` kept, source `owner_set`
- [ ] `set_user_locale` — steps: owner calls it with `locale: 'pt-BR'`; expected: caller's row updated with `owner_set`, another owner's row unchanged
- [ ] Isolation: owner A tries to read owner B's locale by id; expected: the same answer as a missing user
- [ ] Replay: an invite accepted twice with different candidates; expected: the first candidates are kept, the second is refused

## Gate

- [ ] `UTC` literal in `libs/core/src/text.ts` (outside the locale module) — expected: one `locale` violation, allow-list unchanged
- [ ] `toLocaleString()` with no argument in `apps/server/src/*.ts` — expected: one `locale` violation
- [ ] `new Intl.DateTimeFormat('en')` in the locale module — expected: no violation

## E2E (real browser)

- [ ] Browser context with `locale: 'en-US'` and `timezoneId: 'Europe/Lisbon'` accepts an invite — steps: open the invite, complete the passkey; expected: the stored values match the browser, `source: browser`
- [ ] Browser context with no timezone override — expected: the stored value matches the runner's timezone, and is not UTC unless the runner is UTC

## Edge cases found during execution

Empty on purpose. The tester adds one checkbox per new case (input, exact expected outcome) and a regression test for each.

## Adversarial review

The reviewer picks the three claims most likely to be wrong and tries to refute each. Suggested claims: (1) no code path reads a locale without a `UserLocale` argument; (2) no `owner_set` value is overwritten by a browser candidate; (3) the operator ceiling is counted on the UTC day and the owner cap on the owner's local day, with no row double-counted.
