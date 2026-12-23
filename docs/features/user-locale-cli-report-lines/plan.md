# Plan

- [x] Report keys with placeholders in the catalogue, English and pt-BR (`libs/core/src/output-text.ts`).
- [x] `outputTemplateOf` fills named values and throws on a missing one.
- [x] Shared report helpers (`tools/cli/src/report-output.ts`).
- [x] Owner locale read from `status` for every report (`tools/cli/src/account-commands.ts`, `tools/cli/src/whoami-command.ts`).
- [x] Report builders take `locale` (import, extraction, verify, move, restore, watch, whoami).
- [x] Architecture gate `Rule.UserText` with red fixtures (`tools/architecture`).
- [x] Errors as `CommandFailure` with a catalogue key and named values, rendered by `main.ts` (`tools/cli/src/command-failure.ts`).
- [x] Usage, progress, install, login, keychain, session log, watch and callback page text in the catalogue, English and pt-BR.
- [x] Gate coverage for every non-test CLI module, except `fake-*`, `markdown.ts` and `watch-launchd.ts`.

| Step | What breaks | Signal | Back out |
| --- | --- | --- | --- |
| The status call fails before a report | The report is not printed | Command exits with the session error, as before | Revert the locale read in each command |
| The session is gone when a failure is rendered | The failure prints in en-US | `failureLocaleOf` in `tools/cli/src/main.ts` | Show the key instead |
| A report key is missing for a locale | The note line shows and English lines print | `writeReportOf` test in `tools/cli/src/report-output.test.ts` | Add the missing entry |
