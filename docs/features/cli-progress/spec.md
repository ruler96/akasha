# CLI progress every 5 seconds

**Status:** In review
**Tier:** 🟢 (CLI output only; no data, storage or auth change)
**Owner approval:** approved on the owner's behalf by the lead, 2026-12-18 ("feedback has to be fast")
**ADRs:** none; the export fail-fast rule is part of [ADR 0025](../../adr/0025-export-reads-the-brain-as-of-its-first-page.md)
**Not changing:** the final reports on stdout, the exit codes, the import state and resume files, and the server.

## Problem

A 19-minute export failed without a word before the end. Long CLI commands also stay silent between their first call and the first printed line, so a person cannot tell a slow run from a stuck one.

## Goals

- Every long command writes a line to stderr at least every 5 seconds while it runs: the phase, records or items done over the total when known, the rate per second and the time left.
- Export stops on the first page that receives more records of a kind than announced, before writing that page.
- Stdout carries only the final report.

## Non-goals

- `login`, which waits for a person in the browser; a line there would not tell anything new.
- A progress bar or a terminal control sequence; the output is a plain line per interval so it reads in logs.

## Design

`tools/cli/src/progress.ts` holds one reporter. `runWithProgress` starts a timer of 5 seconds, passes an `update` function to the command, and clears the timer when the command returns or throws. Each command reports the phase and its unit: export pages and records, import batches and files, restore batches, verify pages, move items. `alreadyDone` is the baseline of a resumed export, so its rate and time left count only this run.

## Failure handling

| Failure | Result |
| ------- | ------ |
| A command throws | The timer stops; no line is written after the error |
| The total is unknown | The line shows the count without a total and `ETA unknown` |
| More is done than the total | The time left is shown as `00:00` |
| An export page receives more of a kind than announced | The run stops before writing that page; partial file keeps the earlier pages |

## Test strategy summary

Unit tests of the line and the timer with fake timers (`tools/cli/src/progress.test.ts`); export progress and fail-fast, resumed baseline (`tools/cli/src/export-command.test.ts`); verify progress (`tools/cli/src/verify-command.test.ts`).
