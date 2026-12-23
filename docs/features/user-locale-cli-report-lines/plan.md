# Plan

- [x] Report keys with placeholders in the catalogue, English and pt-BR (`libs/core/src/output-text.ts`).
- [x] `outputTemplateOf` fills named values and throws on a missing one.
- [x] Shared report helpers (`tools/cli/src/report-output.ts`).
- [x] Owner locale read from `status` for every report (`tools/cli/src/account-commands.ts`, `tools/cli/src/whoami-command.ts`).
- [x] Report builders take `locale` (import, extraction, verify, move, restore, watch, whoami).
- [x] Architecture gate `Rule.UserText` with red fixtures (`tools/architecture`).
- [ ] Gate coverage for other CLI modules (follow-up, when they gain catalogue text).

| Step | What breaks | Signal | Back out |
| --- | --- | --- | --- |
| The status call fails before a report | The report is not printed | Command exits with the session error, as before | Revert the locale read in each command |
| A report key is missing for a locale | The note line shows and English lines print | `writeReportOf` test in `tools/cli/src/report-output.test.ts` | Add the missing entry |
