# Test plan

- [x] `outputTextOf` returns the English text with no reason for `en-US`, and English with `no-text-for-locale` for `pt-BR` (`libs/core/src/output-text.test.ts`).
- [x] The protocol text (`MEMORY_PROTOCOL`) is never returned by the catalogue, for any key and locale (same file).
- [x] `localeOfAcceptLanguage` takes the first range without its weight, falls back for a missing header and for a wildcard (`libs/core/src/locale.test.ts`).
- [x] The sign-in page declares `lang="en-US"` and keeps the English text when the browser asks for Portuguese (`apps/server/test/passkey-authorization.test.ts`).
- [x] The core and server suites pass (core 607, server 873), and the architecture gate passes (146).
- [x] The invite page reads Accept-Language, declares en-US and records the fallback for Portuguese (`apps/server/test/page-locale.test.ts`).
- [x] The approval page uses the owner's stored locale: a Portuguese owner gets the fallback, an en-US owner gets none (same file).
