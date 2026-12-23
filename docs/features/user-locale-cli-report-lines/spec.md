# The command line report lines follow the owner's language

**Status:** In review
**Tier:** 🟢 (output text only; no storage, owner or auth change)
**Owner approval:** not required
**ADRs:** 0038
**Not changing:** the report values and counts, the error and usage messages, the install steps, the export of files, the prompts, the English output of the existing lines when the owner's language is en-US.

## Problem

The report lines of import, extraction, verify, move, restore, watch and whoami are literals in English, so an owner whose language is pt-BR still reads English reports.

## Goals

- Every report line is built from the output text catalogue with named parameters, in English and pt-BR.
- Each report reads the owner's stored locale from `status`, the same source `whoami` uses; no local setting.
- A locale without text gets the explicit `no-text-for-locale` reason, a note line, and the English lines; never a silent English fallback.
- The architecture gate fails on a literal user-facing string inside a report line function.

## Design

- `libs/core/src/output-text.ts`: report keys with `{name}` placeholders; `outputTemplateOf` fills them and throws on a missing value.
- `tools/cli/src/whoami-command.ts`: `userLocaleOfSession` returns the owner's locale from `status`.
- `tools/cli/src/account-commands.ts`: `processUserLocale` opens the process session and returns that locale.
- `tools/cli/src/report-output.ts`: `dryRunPrefixOf` and `writeReportOf`, which prints the no-text note when the locale has no catalogue.
- Report builders in `import-command.ts`, `extraction-command.ts`, `verify-command.ts`, `move-command.ts`, `watch-run.ts`, `whoami-command.ts` and `main.ts` take `locale`.
- `tools/architecture/src/rules.ts`: `Rule.UserText` flags a letter-bearing literal inside a report line function of the report modules; type nodes and `parse*` functions are exempt.

## Non-goals

- Translating error and usage messages, the install steps, the export message's callers, the prompts, and the markdown content written by export.
- Report function names outside the listed report modules are not covered by the gate yet.
