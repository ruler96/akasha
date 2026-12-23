# Test plan

- [x] `status` returns the owner's stored values after `set_user_locale` (`apps/server/test/owner-tools.test.ts`).
- [x] `whoami` shows the owner's language and time zone in pt-BR labels (`tools/cli/src/whoami-command.test.ts`).
- [x] A status without `userLocale` falls back to en-US and UTC, recorded as `fallback` (same file).
