# 0038. Each user has a language and a timezone from the browser; instants stay UTC; owner caps use the owner's day

- Status: Proposed (owner approved the plan 2026-12-22)
- Date: 2026-12-22
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Supersedes in part: [ADR 0032](0032-jev-spend-is-capped-per-owner-per-utc-day.md). Its rule that the owner's cap is counted per UTC day is replaced by item 6 below. Its operator ceiling, which is deployment-wide, stays on the UTC day unchanged.
- Inspired by: [ADR 0035](0035-no-third-party-in-the-core.md) (the gate enforces what the code may do)

## Context

The system has one language and one day for every user. The verification language is a deployment variable (`JEV_LANGUAGE`). The prompts are in Portuguese. "Today", the overdue window and the daily cap are on the UTC calendar. The owner asked that each user's language and timezone are followed by every part of the system.

Two constraints from the code:

- Stored instants are UTC ISO strings and epoch milliseconds. Changing them would change every stored source.
- The spend ledger is append-only and keyed by the UTC day ([ADR 0032](0032-jev-spend-is-capped-per-owner-per-utc-day.md)). Old rows keep that key.

## Decision

1. Each user has a `locale` (BCP 47) and a `timeZone` (IANA). Each value has a `source`: `browser`, `fallback` or `owner_set`. The four fields are stored on the directory record.
2. The source of truth is the browser that accepts an invite. The acceptance page sends `navigator.language` and the resolved `timeZone` with the passkey registration. The server validates both. At each passkey sign-in, values with `source` `browser` or `fallback` are refreshed from the browser; `owner_set` values are never overwritten.
3. `DEFAULT_LOCALE = en-US` and `DEFAULT_TIME_ZONE = UTC` apply only when the browser gives nothing valid, and they are stored with `source: fallback`. The constants live in `libs/core/src/locale.ts`.
4. Every user record is a row in the `owners` table, for owners and members alike. Migration `0004_user_locale.sql` adds the four columns and fills every existing row with the fallback values and `source: fallback` in the same step. There is no `unset` value. The owner sets their own values with the owner tool `set_user_locale`, stored as `source: owner_set`.
5. Stored instants stay UTC. Calendar day math (`dayOf`, `addDays`, the overdue window, the brief's today and until) takes a required `timeZone`. Display of an instant uses the user's values. New date-only fields are computed from the instant in the user's zone; existing date-only fields are not rewritten.
6. Owner spend caps are keyed on the owner's local day and reset at the owner's local midnight. The deployment-wide operator ceiling stays on the UTC day. No operator-wide cap exists yet; when one is added it counts in UTC. Ledger rows keyed by the UTC day stay readable; new rows use the owner's day key. This supersedes the owner part of ADR 0032.
7. The verification language is derived from the user's `locale` through an explicit table. Prompts are selected by language, each in its own `*.prompt.ts` file. A language with no prompt or Jev text uses `en-US` and records the reason.
8. Protocol text read by models (MCP instructions, memory protocol, tool descriptions, MCP prompts) stays English. Everything a person reads follows the user's locale where a translation exists.
9. The architecture gate gets a `locale` rule: literal zones, tags, `UTC`, and `toLocale*` or `Intl` calls without an explicit locale or timezone are allowed only in the locale module, and calendar day math takes a `timeZone`.

10. Member inheritance. Members have no user row today: a member is a person who accepted an invite, and they are stored as `owners` rows with a passkey, the same as owners. So the four columns go on `owners` now. When the member feature moves members to their own record, the member row inherits the columns by copying them from the `owners` row in that feature's migration, with their `source` values unchanged. No value is derived again, and a member keeps `browser` or `owner_set` exactly as captured.

## How it is enforced

- The `locale` rule in `tools/architecture`, with red fixtures before the implementation, named in AGENTS.md.
- The backfill writes fallback values with their source, never a value without one.
- Required `timeZone` parameters make a missing zone a compile error, not a runtime default.
- The owner's values are set before the verification language switches to the user's value (plan, sequencing).

## Options rejected

- Store and compute everything in the user's zone. Stored instants would become local dates, and sources and ledger rows written before the change would need rewriting.
- Keep one deployment-wide language and zone. It does not meet the requirement that each user is served in their own language and day.
- Default the owner to `pt-BR` and `America/Sao_Paulo` in the migration. It is a silent default written into data; the owner sets those values explicitly.
- Ask the user for their language on the first prompt rather than capturing it at invite acceptance. It delays the first useful answer and cannot be validated before the first verdict.
- Move the operator's ceiling to local days. The operator is not a user, and the ceiling is one deployment-wide limit.
- Rewrite existing date-only fields to local days. It would change stored history for no benefit to the reader.

## Consequences

- Every day-math caller changes signature, and tests that assume UTC must pass an explicit zone. This is the largest part of the work.
- Existing users have fallback values until they sign in again or the owner changes theirs. Behavior changes for them only at L6, after the owner's values are set.
- The owner's cap resets at their local midnight, while the operator ceiling resets at UTC midnight. Both are documented.
- Protocol text stays English. Clients that want a localized summary request it from the user's own model.

## Reopen when

- A second language needs texts that do not fit the table in `libs/core/src/locale.ts`.
- Members stop being rows in `owners`, for example when roles move to a separate people table. The values then move with them.
- The operator's ceiling should follow an owner's day. That needs a new ADR.
