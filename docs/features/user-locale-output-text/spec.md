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
- The sign-in and invite pages read the browser's `Accept-Language` header. Without a valid value they use `en-US`, which is the fallback.
- The approval page uses the owner's stored locale (L3). Without a stored owner it uses the header.
- Every page declares its language in `<html lang>`, and a page with no text for its locale records `data-text-fallback="no-text-for-locale"`.

## Non-goals

- Portuguese copy (part 2, decided by team-lead). The catalogue has pt-BR entries for its keys; other languages still fall back to English with `no-text-for-locale`.
- The error and refusal texts outside the page titles (for example the invalid-invite and invalid-approval bodies, and the approval body). Their titles follow the locale; their bodies follow in part 2.
- A database row for the fallback. The reason is recorded on the page itself, as `data-text-fallback`, where the page's language is declared.

## Design

- `libs/core/src/output-text.ts`: `OutputTextKey`, `OutputFallbackReason`, `outputTextOf`.
- `libs/core/src/locale.ts`: `localeOfAcceptLanguage({ acceptLanguage })` takes the first range of the header and parses it with `parseBrowserLocale`.
- `apps/server/src/authorization.ts`: the sign-in page uses the catalogue and the header locale.
- `apps/server/src/responses.ts`: `pageResponse` takes the `OutputText` of its title, so the language and the fallback reason travel with the page.
- `apps/server/src/request-locale.ts`: `requestLocaleOf` reads the header.

## Failure handling

A missing or invalid `Accept-Language` never blocks sign-in: it falls back to `en-US`, and the page still renders. A missing catalogue for a locale never raises: it returns the English text with the reason.
