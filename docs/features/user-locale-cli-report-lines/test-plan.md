# Test plan

- [x] Each report line in pt-BR: move, verify (real and dry run), extraction retry, watch status (`tools/cli/src/report-output.test.ts`).
- [x] Import report lines in English keep their existing expectations (`tools/cli/src/import-command.test.ts`, `tools/cli/src/reference-display.test.ts`).
- [x] Extraction, verify, move and watch English lines with `DEFAULT_LOCALE` (`tools/cli/src/extraction-command.test.ts`, `tools/cli/src/verify-command.test.ts`, `tools/cli/src/move-command.test.ts`, `tools/cli/src/watch-run.test.ts`).
- [x] A locale without text prints the no-text note before the English lines, and a locale with text prints no note (`tools/cli/src/report-output.test.ts`).
- [x] Catalogue template fills named values in en and pt-BR, returns `no-text-for-locale` for a missing locale, and throws on a missing value (`libs/core/src/output-text.test.ts`).
- [x] A report function with a letter-bearing literal fails the gate, and catalogue lookups and separators pass (`tools/architecture/test/architecture.test.ts`).
