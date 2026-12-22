# Random bytes come through the Random port

**Status:** In review
**Tier:** 🟡 (changes a core port type and the composition roots; no owner, storage or auth change)
**Owner approval:** not required
**ADRs:** [0030](../../adr/0030-dependency-rule-and-composition-root.md)
**Not changing:** the uuid and fraction members, the owner-isolation rules, the invite token format.

## Problem

Random bytes were drawn from the global Web Crypto API in several server modules, so the Random port could not supply them and tests could not control them. The core port had no byte member, and the system implementation lived in `libs/core`, where the forbidden-API gate does not allow crypto.

## Goals

- The Random port gives bytes: `bytes({ length })`.
- The system implementation is an adapter in `apps/server`, built once in the composition roots.
- The adapter has a contract test that imports it directly.

## Non-goals

- Passing random into `responses.ts`, `connection-selection.ts` and `invite-token.ts`. Their global crypto calls stay, and their allow-list entries stay, until a follow-up threads the port through.

## Design

- `libs/core/src/random.ts`: `Random` gains `bytes`; `systemRandom` leaves core.
- `apps/server/src/random-adapter.ts`: `systemRandom()` returns the system Random.
- `BrainStore` gets `protected abstract randomPort(): Random`. `src/index.ts` and `e2e/worker.ts` return `systemRandom()`, and `test/worker-entry.ts` returns the test helper.
- `serveRequest` takes `random`; it flows to `createAuthorizationOptions` and `handleInvite`.
- Test files and `scripts/token-local.ts` use `test/system-random.ts`.

## Failure handling

None at runtime. A missing `random` is a type error at compile time.
