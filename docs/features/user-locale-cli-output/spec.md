# The command line reads the owner's language and time zone

**Status:** In review
**Tier:** 🟢 (a read-only status field and labels; no storage, owner or auth change)
**Owner approval:** not required
**ADRs:** 0038
**Not changing:** the stored values, the `set_user_locale` tool, the English output of the existing lines (roles, counts, server name).

## Problem

The command line prints in English whatever the owner's language, and does not show which language and time zone the owner has stored.

## Goals

- `status` returns the caller's stored locale and time zone, with their sources.
- `akasha whoami` shows the owner's language and time zone, with its labels in the owner's language.
- When the server returns no locale, the command line uses en-US and UTC, recorded as `fallback`.

## Design

- `apps/server/src/harness-tools.ts`: `status` content adds `userLocale` from the request context.
- `tools/cli/src/whoami-command.ts`: the schema reads `userLocale` optionally; `whoamiOf` replaces a missing value with the fallback, recorded as `fallback`.
- `libs/core/src/output-text.ts`: `LanguageLabel` and `TimeZoneLabel` in English and pt-BR.

## Non-goals

- Translating the report lines of import, extraction, verify, move and watch. They need parameterised catalogue entries, which are a separate decision.
