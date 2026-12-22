# Per-user language and timezone

**Status:** Approved (plan) 2026-12-22; code waits for the L2 to L7 PRs
**Tier:** 🔴 (touches the directory schema, passkey registration, the spend ledger, every prompt, and every user-facing string)
**Owner approval:** approved 2026-12-22 (answers below)
**ADRs:** [0038](../../adr/0038-user-locale-and-timezone.md), which supersedes in part [0032](../../adr/0032-jev-spend-is-capped-per-owner-per-utc-day.md) (the owner's cap; the operator ceiling stays as written there)
**Not changing:** stored instants (UTC ISO strings and epoch milliseconds); the Jev verifier's cost model; the MCP protocol text read by models (English); the memory format of sources; date-only fields already stored (they are not rewritten).

## Problem

Every user of akasha reads, writes and asks in their own language and lives in their own day. Today the system has one language and one day for everyone:

- The verification language is a deployment variable (`JEV_LANGUAGE`, `pt-BR` in `wrangler.toml`), so every owner's Jev texts and verdicts use it.
- The vision prompt, the edge-extraction prompt and the transcription language are fixed to Portuguese.
- "Today", the overdue window, the brief's `today` and `until`, and the daily spend cap are computed on the UTC calendar.
- The directory record has no locale or timezone at all.

A member in Brazil and a member in Lisbon get the same Portuguese prompts and the same UTC day. The owner asked for each user's language and timezone to be respected by every part of the system.

## Goals

- Each user has a `locale` (BCP 47, for example `pt-BR`) and a `timeZone` (IANA, for example `America/Sao_Paulo`) on the directory record.
- Each value records its source: `browser`, `fallback` or `owner_set`. A value is never a silent default.
- The values are captured from the browser where the person accepts an invite, validated on the server, and refreshed at passkey sign-in while the source is not `owner_set`.
- Any user can change their own values with the owner tool `set_user_locale`.
- Everything a person reads (pages, errors, refusals, CLI output, dates in tool results) follows the user's values. Prompts and Jev texts follow the user's language.
- Stored instants stay UTC. Calendar day math and display use the user's `timeZone`.
- Spend caps are per owner, counted on the owner's local day, with the reset at the owner's local midnight. The operator's deployment-wide ceiling stays on the UTC day.
- No hardcoded `pt-BR`, `pt`, `UTC`, IANA zone or `Intl` call outside the locale module, enforced by the architecture gate.

## Non-goals

- Localizing protocol text read by models (MCP instructions, memory protocol, tool descriptions, MCP prompts). They stay English.
- A translation workflow for new languages. This feature provides the mechanism; each language ships its own prompt and Jev texts later.
- Rewriting existing date-only fields (for example `ingestedAt` sliced to a date). New date fields are computed from the instant in the user's zone; old ones keep their value.
- Per-box or per-connection locale. The locale belongs to the person.

## Design

### Source of truth

The browser where the person accepts the invite is the source of truth. The acceptance page sends, with the passkey registration:

- `navigator.language` as the locale candidate;
- `Intl.DateTimeFormat().resolvedOptions().timeZone` as the timezone candidate.

The server validates each candidate:

- the locale is a canonical BCP 47 tag (`Intl.getCanonicalLocales` accepts it);
- the timezone is an IANA name that `Intl.DateTimeFormat` accepts with `{ timeZone }`.

A valid candidate is stored with `source: browser`. A missing or invalid candidate is replaced by the fallback and stored with `source: fallback`. The fallback never blocks sign-in or the invite.

At each passkey sign-in, the sign-in page sends the browser's candidates again. Values with `source: browser` or `source: fallback` are refreshed from them. A value with `source: owner_set` is never overwritten by a browser candidate.

### Fallback

`DEFAULT_LOCALE = en-US` and `DEFAULT_TIME_ZONE = UTC`. They live in `libs/core/src/locale.ts` and nowhere else. They are used only when the browser gives nothing valid, and they are stored with `source: fallback`.

### Members

Members are user records too. Today a person with an account is a row in `owners`: an invite with no owner creates one, and an invite that names an owner only adds a passkey to that owner. Members therefore live in the same `owners` table, and the same four columns apply to them. Role is still per connection (`AgentRole`), not per user, so a member's language and timezone do not depend on the role they connect with.

Migration `apps/server/migrations/0004_user_locale.sql`:

```sql
ALTER TABLE owners ADD COLUMN locale TEXT;
ALTER TABLE owners ADD COLUMN locale_source TEXT;
ALTER TABLE owners ADD COLUMN time_zone TEXT;
ALTER TABLE owners ADD COLUMN time_zone_source TEXT;
UPDATE owners SET locale = 'en-US', locale_source = 'fallback', time_zone = 'UTC', time_zone_source = 'fallback' WHERE locale IS NULL;
```

SQLite cannot add a `NOT NULL` column without a default, and the migration must not leave a default behind. So the columns are nullable at the schema level. The migration fills every existing row in the same step, and the insert path (`apps/server/src/directory.ts`) always writes the candidates or the fallback. Any read of a `NULL` value throws. There is no `unset` state.

### Existing users (backfill)

The migration gives every existing row the fallback values with `source: fallback`. No row is left without a value, and no code reads a missing one. The owner's own values are set explicitly with the owner tool `set_user_locale`, which stores `source: owner_set`. The owner sets `pt-BR` and `America/Sao_Paulo` right after L3 deploys (team-lead does this step; no code does it). L6 (language from the user) merges only after that. Until L6, `JEV_LANGUAGE` stays as it is, so nothing flips.

### Where the values live and how code reads them

- Every user record lives in the `owners` table: owners and members alike (see Members below). The four columns are added there.
- The value reaches code as a `UserLocale` value, `{ locale, timeZone, localeSource, timeZoneSource }`, loaded from the directory per request and placed on the request context next to the role. Nothing reads it from a global, and no function reads the directory on its own.

### Day math and display

- Stored instants stay UTC.
- `dayOf`, `todayIsoDate`, `addDays`, `subtractDays`, the overdue window, the brief's `today` and `until`, and `open_commitments` take a required `timeZone`. There is no default.
- New date-only fields are computed from the instant in the user's zone. Existing date-only fields are not rewritten.
- Display of an instant in a tool result, a page or CLI output uses the user's `locale` and `timeZone`.

### Spend caps

- The owner's cap is counted on the owner's local day, and the reset is at the owner's local midnight.
- The operator's deployment-wide ceiling stays on the UTC day, because the operator is not a user.
- Ledger rows written before this change are keyed by the UTC day and stay readable. New rows use the owner's day key.
- This supersedes, in part, [ADR 0032](../../adr/0032-jev-spend-is-capped-per-owner-per-utc-day.md): its owner cap moves from the UTC day to the owner's local day. Its operator ceiling stays on the UTC day, and ADR 0038 says so explicitly.

### Language for verification and prompts

- The verification language is derived from the user's `locale` through an explicit table in the locale module (for example `pt-BR` maps to Portuguese, `en-US` to English). It replaces `JEV_LANGUAGE` for user-facing verdicts. This happens in L6.
- The vision prompt, the edge-extraction prompt and the transcription language are selected by the user's language. Each prompt lives in its own `*.prompt.ts` file.
- When a language has no prompt or no Jev text, the system uses `en-US` and records the reason. The result carries `requestedLocale`, `usedLocale` and `reason: no-text-for-locale`, and the reason is written to the Jev or media record.

### Output text

Everything a person reads follows their locale where a translation exists: the consent and invite pages, errors and refusals shown to the user, CLI output, and dates in tool results. Where no translation exists, English is used with the reason recorded. Protocol text read by models stays English.

### Gate

The architecture gate gets a `locale` rule (new `Rule` value, named in AGENTS.md):

- The literals `UTC`, IANA zone names, BCP 47 tags, and `toLocale*` or `Intl.*` calls without an explicit `locale` or `timeZone` argument are allowed only in the locale module and its constants.
- Calendar day math functions must take a `timeZone` parameter.

### Interfaces

- `libs/core/src/locale.ts`: `DEFAULT_LOCALE`, `DEFAULT_TIME_ZONE`, the `LocaleSource` enum (`Browser`, `Fallback`, `OwnerSet`), `parseBrowserLocale`, `parseBrowserTimeZone`, and the `UserLocale` type.
- `apps/server`: the acceptance page and passkey registration accept the two candidates; the directory stores the four columns; `set_user_locale` is an owner tool.
- The CLI reads the same values from its configuration.

### Failure handling

- An invalid browser value never blocks sign-in: it is replaced by the fallback and recorded.
- A prompt or Jev text missing for a language never raises: it uses `en-US` and records the reason.
- A stored value that does not parse is a hard error at read time, not a silent default.

## Approved answers

| Question | Answer | Date |
| -------- | ------ | ---- |
| Defaults for existing users | Browser at invite acceptance and at each passkey sign-in while not `owner_set`; `DEFAULT_LOCALE = en-US` and `DEFAULT_TIME_ZONE = UTC` only when the browser gives nothing valid, stored as `fallback`. Backfill sets existing rows to `fallback`. Owner sets `pt-BR` and `America/Sao_Paulo` after L3 deploys; L6 waits for that. | 2026-12-22 |
| Protocol text (MCP instructions, memory protocol, tool descriptions) | Stays English. Everything a person reads follows their locale: consent and invite pages, errors and refusals, CLI output, dates in tool results. | 2026-12-22 |
| Spend cap | Per owner, keyed on the owner's local day, reset at the owner's local midnight. The deployment-wide operator ceiling stays on the UTC day. Existing UTC-keyed rows stay readable. ADR 0038 supersedes the owner part of ADR 0032 explicitly. | 2026-12-22 |
| Existing date-only fields | Not rewritten; new ones are computed from the instant in the user's zone. Recorded in ADR 0038. | 2026-12-22 |
| ADR number | 0038 (0036 is the storage port, 0037 is entity linking). | 2026-12-22 |
| Members | Decided: locale and timezone belong to every user record, owner and member alike. Members have no user row today, so the four columns go on the `owners` table (migration 0004) and a member row inherits them when the member feature lands (ADR 0038, decision 10). | 2026-12-22 |
| Existing users | Captured at the next passkey sign-in and with `set_user_locale`. Team-lead sets the owner's values after the L3 deploy, before L6. | 2026-12-22 |

## Test strategy summary

Red fixtures first for the gate rule and the parser; unit tests for the validation, fallback and source; day-math tests across a DST change and a midnight in a non-UTC zone; caps counted on the owner's local day with the UTC ledger rows still readable; a request-level test that the acceptance page's candidates are stored and that `owner_set` is never overwritten; an e2e test with a browser that sends `en-US` and `Europe/Lisbon`. Full list in [test-plan.md](test-plan.md).
