# The CLI fake session log honors the tail contract

**Status:** In review
**Tier:** 🟢 (test double only; no runtime, owner, storage or auth change)
**Owner approval:** not required
**ADRs:** none
**Not changing:** the real session log, its rotation, or what the CLI writes.

## Problem

`createFakeSessionLog` in `tools/cli/test/fakes/fake-session-log.ts` returned `JSON.stringify` of the raw attempt facts from `tail`. The real log persists lines with `at`, `pid` and `command` added, so a test that asserted on those fields would pass against the fake and fail against the real log.

## Goals

- The fake takes `clock`, `pid` and `command` and persists lines the same way the real log does.
- `entries` keeps returning the attempts, so existing assertions are unchanged.

## Design

- `createFakeSessionLog({ clock, pid, command })` with named parameters and no defaults.
- `session.test.ts` passes `systemClock`, the test process pid and `login`.

## Failure handling

None at runtime; test-only code.
