# Output text follows the user's locale, with a recorded English fallback (L7, part 1)

**Status:** In review
**Tier:** 🟡 (the sign-in page declares its language; no owner, storage or auth change)
**Owner approval:** approved in the user-locale plan (2026-12-22)
**ADRs:** [0038](../../adr/0038-user-locale-and-timezone.md) (decision 8: protocol text stays English; everything a person reads follows their locale where a translation exists)
**Not changing:** protocol text read by models (MCP instructions, memory protocol, tool descriptions); stored values; the sign-in flow.

## Problem

Every page and error string is English literal text. The sign-in page has no declared language, and no mechanism exists to pick a text by the user's locale or to record when a text is missing for that locale.

## Goals

- A catalogue of output texts keyed by `OutputTextKey`, with an English entry for every key.
- `outputTextOf({ key, locale })` returns the text, the locale it used, and `reason: no-text-for-locale` when the requested locale has no catalogue.
- The sign-in page reads the browser's `Accept-Language` header. Without a valid value it uses `en-US`, which is the fallback.
- The sign-in page declares its language in `<html lang>`.

## Non-goals

- Portuguese copy. The catalogue has no pt-BR entries yet; they come in part 2, once the wording is approved.
- The invite, approval and other English-only pages. They pass `DEFAULT_LOCALE` explicitly and follow later.
- Recording the reason in a database row. Part 1 returns it from `outputTextOf`; no caller stores it yet.

## Design

- `libs/core/src/output-text.ts`: `OutputTextKey`, `OutputFallbackReason`, `outputTextOf`.
- `libs/core/src/locale.ts`: `localeOfAcceptLanguage({ acceptLanguage })` takes the first range of the header and parses it with `parseBrowserLocale`.
- `apps/server/src/authorization.ts`: the sign-in page uses the catalogue and the header locale.
- `apps/server/src/responses.ts`: `pageResponse` takes a required `language`.

## Failure handling

A missing or invalid `Accept-Language` never blocks sign-in: it falls back to `en-US`, and the page still renders. A missing catalogue for a locale never raises: it returns the English text with the reason.
