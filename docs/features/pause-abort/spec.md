# The system pause rejects when aborted

**Status:** In review
**Tier:** 🟢 (a test-covered adapter fix; no storage, owner or auth change)
**Owner approval:** not required
**ADRs:** none
**Not changing:** the Pause port's signature, and the resolved-after-delay behaviour.

## Problem

`systemPause` only listened for the timer and cleared it on abort, so a paused caller waited forever when its signal aborted. Callers that cancel a wait (for example the deadline helper and the verifier retries) never settled.

## Goals

- An aborted pause rejects with the signal's reason, at once when the signal is already aborted.
- A pause that elapses still resolves.

## Design

- `libs/timing/src/adapters/pause-adapter.ts`: the promise rejects with `signal.reason` on abort, clears the timer, and rejects immediately when the signal is already aborted.
