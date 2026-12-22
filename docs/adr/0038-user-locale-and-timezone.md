# 0038. Each user has a language and a timezone captured from the browser; instants stay UTC and day math uses the user's zone

- Status: Proposed
- Date: 2026-12-22
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [ADR 0032](0032-jev-spend-is-capped-per-owner-per-utc-day.md) (the spend cap counts UTC days), [ADR 0035](0035-no-third-party-in-the-core.md) (the gate enforces what the code may do)

## Context

The system has one language and one day for every user. The verification language is a deployment variable (`JEV_LANGUAGE`). The prompts are in Portuguese. "Today", the overdue window and the daily cap are on the UTC calendar. The owner asked that each user's language and timezone are followed by every part of the system, with the owner's and members' values stored per user.

Two constraints from the code:

- Stored instants are UTC ISO strings and epoch milliseconds. Changing them would change every stored source.
- The spend ledger is append-only and keyed by the UTC day ([ADR 0032](0032-jev-spend-is-capped-per-owner-per-utc-day.md)). Its key is part of the money limit, not the display.

## Decision

1. Each user has a `locale` (BCP 47) and a `timeZone` (IANA). Each value has a `source`: `browser`, `fallback` or `unset`. The four fields are stored on the user's directory record.
2. The source of truth is the browser that accepts an invite. The acceptance page sends `navigator.language` and the resolved `timeZone` with the passkey registration. The server validates both and stores them with `source: browser`.
3. The fallback is `en-US` and `UTC`. It applies only when the browser gives nothing or gives something invalid, and it is recorded as `source: fallback`. The constants live in one module, `libs/core/src/locale.ts`.
4. A user with no captured value has `source: unset`. The sign-in page captures the values on the next passkey sign-in, and an owner tool, `set_user_locale`, sets or changes the caller's own values.
5. Stored instants stay UTC. Calendar day math (`dayOf`, `addDays`, the overdue window, the brief's today and until) takes a required `timeZone`. Display of an instant uses the user's values.
6. The daily spend cap keeps accounting on the UTC day. The reset time shown to a user is converted to the user's timezone. The ledger does not change key.
7. The verification language is derived from the user's `locale` through an explicit table. Prompts are selected by language, each in its own `*.prompt.ts` file. A language with no prompt or Jev text uses `en-US` and records the reason.
8. The architecture gate gets a `locale` rule: literal zones, tags, `UTC`, and `toLocale*` or `Intl` calls without an explicit locale or timezone are allowed only in the locale module, and calendar day math takes a `timeZone`.

## How it is enforced

- The `locale` rule (`tools/architecture`) with red fixtures before the implementation, named in AGENTS.md.
- The schema migration writes `unset`, never a default value.
- Required `timeZone` parameters make a missing zone a compile error, not a runtime default.
- The owner's values are set explicitly before the reading code deploys (plan, sequencing).

## Options rejected

- Store and compute everything in the user's zone. Stored instants would become local dates, and sources and ledger rows written before the change would need rewriting.
- Keep one deployment-wide language and zone. It does not meet the requirement that each user is served in their own language and day.
- Default the owner to `pt-BR` and `America/Sao_Paulo` in the migration. It is a silent default written into data, so the owner sets those values explicitly instead.
- Ask the user for their language on the first prompt rather than capturing it at invite acceptance. It delays the first useful answer and cannot be validated before the first verdict.
- Change the spend ledger to local days. It would move the cap boundary for existing rows and needs a migration of an append-only table.

## Consequences

- Every day-math caller changes signature, and tests that assume UTC must pass an explicit zone. This is the largest part of the work.
- Existing users stay `unset` until they sign in again or the owner sets their values. A user who has not signed in cannot reach paths that need a locale; they get the `LocaleUnset` outcome.
- The spend reset shown to a user may be a different clock time from the ledger's UTC midnight. The ledger is unchanged and the display is documented.
- Protocol text (MCP instructions, memory protocol, tool descriptions) stays English until the owner decides otherwise (spec open question 1).

## Reopen when

- A second language needs texts that do not fit the table in `libs/core/src/locale.ts`.
- The owner decides the spend cap should reset at the user's local midnight. That needs a new ADR and a ledger migration.
- Members need a record separate from the owner's, which changes where the values live (spec open question 4).
