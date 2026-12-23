# The command line text follows the owner's language

**Status:** In review
**Tier:** 🟢 (output text only; no storage, owner or auth change)
**Owner approval:** not required
**ADRs:** 0038
**Not changing:** the report values and counts, the export of files, the English output of every text when the owner's language is en-US.

## Problem

The report lines, error messages, usage text, progress lines, install steps, sign-in messages and the sign-in page of the command line are literals in English, so an owner whose language is pt-BR still reads English.

## Goals

- Every text of the command line is catalogue text with named parameters, in English and pt-BR: report lines, errors (`CommandFailure`), usage, progress phases and estimates, install steps, login and logout messages, keychain and session log messages, the watch agent messages and the pages of the sign-in callback server.
- The only exceptions are the `fake-*` test doubles, the markdown content written by export (`markdown.ts`) and the launchd plist XML (`watch-launchd.ts`).
- Each report reads the owner's stored locale from `status`, the same source `whoami` uses; no local setting.
- A locale without text gets the explicit `no-text-for-locale` reason, a note line, and the English lines; never a silent English fallback.
- Before an owner session exists, usage and error text use en-US and UTC with source fallback; usage text is catalogue text in both languages, with flags, placeholders and command names verbatim.
- The architecture gate fails on a prose literal in any non-test module of `tools/cli/src`, outside the exceptions above.

## Design

- `libs/core/src/output-text.ts`: report keys with `{name}` placeholders; `outputTemplateOf` fills them and throws on a missing value.
- `tools/cli/src/whoami-command.ts`: `userLocaleOfSession` returns the owner's locale from `status`.
- `tools/cli/src/account-commands.ts`: `processUserLocale` opens the process session and returns that locale; `processLocaleOrFallback` returns the fallback locale when there is no token in the environment and no keychain item, and `processUserLocale` otherwise.
- `tools/cli/src/command-failure.ts`: `CommandFailure` carries a catalogue key and named values; `main.ts` renders it in the locale of the person, and any other error keeps its message.
- `tools/cli/src/report-output.ts`: `dryRunPrefixOf` and `writeReportOf`, which prints the no-text note when the locale has no catalogue.
- Progress phases, units and estimates, the sign-in callback pages, the login, logout, setup and watch install messages take `locale` from the caller.
- Report builders in `import-command.ts`, `extraction-command.ts`, `verify-command.ts`, `move-command.ts`, `watch-run.ts`, `whoami-command.ts` and `main.ts` take `locale`.
- `tools/architecture/src/rules.ts`: `Rule.UserText` flags a prose literal (a string or template chunk with two words separated by one space) in every non-test module of `tools/cli/src`, except `fake-*` modules, `markdown.ts` and `watch-launchd.ts`; type nodes are skipped.

## Non-goals

- Translating the markdown content written by export, the launchd plist XML and the `fake-*` test doubles.
- Failure text: `failureOutputOf` renders a command failure in the owner's locale; when the owner's locale cannot be read, it renders in en-US and prints the `ownerLocaleUnavailable` note. No silent fallback.
- Heuristic limit of the gate: single-word text (for example `Bearer` or `Icon`) is not caught, so a one-word user-facing literal can pass it.
