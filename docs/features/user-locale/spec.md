# Per-user language and timezone

**Status:** Draft
**Tier:** 🔴 (touches the directory schema, passkey registration, the spend ledger, every prompt, and every user-facing string)
**Owner approval:** pending
**ADRs:** [0038](../../adr/0038-user-locale-and-timezone.md)
**Not changing:** stored instants (they stay UTC ISO strings and epoch milliseconds); the Jev verifier's cost model; the MCP protocol text clients read (see open questions); the memory format of sources.

## Problem

Every user of akasha reads, writes and asks in their own language and lives in their own day. Today the system has one language and one day for everyone:

- The verification language is a deployment variable (`JEV_LANGUAGE`, `pt-BR` in `wrangler.toml`), so every owner's Jev texts and verdicts use it.
- The vision prompt, the edge-extraction prompt and the transcription language are fixed to Portuguese.
- "Today", the overdue window, the brief's `today` and `until`, and the daily spend cap are computed on the UTC calendar.
- The owner's record has no locale or timezone at all.

A member in Brazil and a member in Lisbon, or a member who writes in English, get the same Portuguese prompts and the same UTC day. The owner asked for the language and the timezone of each user to be respected by every part of the system.

## Goals

- Each user has a `locale` (BCP 47, for example `pt-BR`) and a `timeZone` (IANA, for example `America/Sao_Paulo`), stored on the user's record.
- Each value records where it came from: `source: browser | fallback | unset`. A value is never a silent default.
- The value is captured from the browser of the person who accepts an invite, and it is validated on the server.
- Users who have no captured value (today, the owner) are captured on their next passkey sign-in page, and any user can change their own value through an owner tool.
- Prompts, Jev texts, day boundaries, daily caps and user-facing strings follow the user's values.
- Stored instants stay UTC. Calendar day math and display use the user's `timeZone`.
- No hardcoded `pt-BR`, `pt`, `UTC`, IANA zone or `Intl` call outside the locale module, enforced by the architecture gate.

## Non-goals

- Translating the MCP protocol text, the memory protocol, the tool descriptions and the MCP prompts (open question 1).
- A translation workflow for new languages. This feature provides the mechanism; each new language ships its own prompt and Jev texts later.
- Changing how sources store their dates. Source dates keep the instant they were ingested in UTC; only the day shown to the user changes.
- Per-box or per-connection locale. The locale belongs to the person, not to the connection.

## Design

### Source of truth

The browser where the person accepts the invite is the source of truth. The acceptance page sends, with the passkey registration:

- `navigator.language` as the locale candidate;
- `Intl.DateTimeFormat().resolvedOptions().timeZone` as the timezone candidate.

The server validates each candidate:

- the locale must be a canonical BCP 47 tag (`Intl.getCanonicalLocales` accepts it and it round-trips);
- the timezone must be an IANA name that `Intl.DateTimeFormat` accepts with `{ timeZone }`.

A valid candidate is stored with `source: browser`. A missing or invalid candidate is replaced by the fallback and stored with `source: fallback`. The fallback is never an error that blocks the invite.

### Fallback

The fallback is `en-US` and `UTC`. Both constants live in the locale module, and nowhere else. The fallback is recorded in the source field, so an audit can tell a user who chose `en-US` from a user whose browser gave nothing.

### Existing users

Users created before this feature have `source: unset`. Two paths capture their values:

1. The passkey sign-in page, when the user's value is `unset`, sends the browser's candidates and asks the user to confirm them. The stored source becomes `browser` after confirmation.
2. An owner tool, `set_user_locale`, sets or changes the caller's own `locale` and `timeZone`. The source becomes `browser` when the value came from the page, and it is recorded as `fallback` only when the caller sends nothing.

The owner's values are set explicitly by the owner after deploy (see plan, sequencing). Behavior does not change from one language to another without that explicit step.

### Where the values live and how code reads them

- The directory record (today the `owners` table) gains `locale`, `locale_source`, `time_zone`, `time_zone_source`. A migration adds the columns with `unset` as the source and no value. The migration writes no default value.
- The value reaches code as a `UserLocale` value, `{ locale, timeZone, localeSource, timeZoneSource }`, loaded from the directory per request and placed on the request context next to the role. Nothing reads it from a global, and no function reads the directory on its own.
- A user with `unset` values cannot reach code paths that need a locale. Those paths return an explicit `LocaleUnset` outcome that the caller shows as a single sentence asking the user to confirm their language and timezone on the sign-in page. Paths that do not need a locale (listing, storing an instant) keep working.

### Day math and display

- Stored instants stay UTC.
- `dayOf`, `todayIsoDate`, `addDays`, `subtractDays`, the overdue window, the brief's `today` and `until`, and `open_commitments` take a `timeZone` argument. The argument is required; there is no default.
- Display of an instant in a tool response or a CLI output uses the user's `locale` and `timeZone`.
- The daily spend cap keeps accounting on the UTC day, as [ADR 0032](../../adr/0032-jev-spend-is-capped-per-owner-per-utc-day.md) says. The reset time shown to the user is converted to their timezone. See open question 2.

### Language for verification and prompts

- The verification language is derived from the user's `locale` through an explicit table in the locale module (for example `pt-BR` maps to Portuguese, `en-US` to English). It replaces the `JEV_LANGUAGE` deployment variable for user-facing verdicts.
- The vision prompt, the edge-extraction prompt and the transcription language are selected by the user's language. Each prompt lives in its own `*.prompt.ts` file, as the project rule requires.
- When a language has no prompt or no Jev text, the system uses `en-US` and records the reason. The result carries `requestedLocale`, `usedLocale` and `reason: no-text-for-locale`. The reason is also written to the Jev or media record, so a later review can see which texts were used.

### Gate

The architecture gate gets a `locale` rule (new `Rule` value, named in AGENTS.md):

- The literals `UTC`, IANA zone names, BCP 47 tags, and `toLocale*` or `Intl.*` calls without an explicit `locale` or `timeZone` argument are allowed only in the locale module and its constants file.
- Calendar day math functions must take a `timeZone` parameter.

### Interfaces

- `libs/core/src/locale.ts`: the constants are `FALLBACK_LOCALE = 'en-US'` and `FALLBACK_TIME_ZONE = 'UTC'`, the `LocaleSource` enum (`Browser`, `Fallback`, `Unset`), `parseBrowserLocale`, `parseBrowserTimeZone`, and the `UserLocale` type.
- `apps/server`: the acceptance page and passkey registration accept the two candidates; the directory stores the four columns; `set_user_locale` is an owner tool.
- The CLI reads the same values from its configuration; until that exists, it fails with `LocaleUnset`.

### Failure handling

- An invalid browser value never blocks sign-in: it is replaced by the fallback and recorded.
- A user with `unset` values gets `LocaleUnset` only on paths that need a locale, with the sentence in the design above.
- A prompt or Jev text missing for a language is never an exception: it uses `en-US` and records the reason.
- An unrecognized value stored in the database is a hard error at read time, not a silent default.

## Open questions → answers

| Question | Options | Owner's answer | Date |
| -------- | ------- | -------------- | ---- |
| 1. Does the protocol text (MCP instructions, memory protocol, tool descriptions, MCP prompts) follow the user's language? | a) stays English; b) follows the user's language | pending (recommended: a, because AI clients read it and localizing it changes the contract) | |
| 2. Is the daily spend cap one per owner on the UTC day (ADR 0032), or does it reset at the user's local midnight? | a) keep UTC accounting, show the reset in the user's zone; b) change the ledger to local days | pending (recommended: a, because a money cap has to count one unambiguous day, and b needs a ledger migration) | |
| 3. Which values do existing users get before they capture their own? | a) the owner sets `pt-BR` and `America/Sao_Paulo` explicitly after deploy, before the reading code switches on; everyone else stays `unset` until their next sign-in; b) the fallback `en-US` and `UTC` for every unset user | pending (team-lead: the owner's values are set explicitly after deploy, so behavior does not flip from Portuguese to English) | |
| 4. Members: is the `owners` table renamed to a user record in this feature, or only extended? | a) extend now; b) rename in the member feature | pending (recommended: a) | |

## Test strategy summary

Red fixtures first for the gate rule and the parser; unit tests for the validation, the fallback and the source field; day-math tests across a DST change and a midnight in a non-UTC zone; a request-level test that the acceptance page's candidates are stored; an e2e test of a browser that sends `en-US` and `Europe/Lisbon`. Full list in [test-plan.md](test-plan.md).
