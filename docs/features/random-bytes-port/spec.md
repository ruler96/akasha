# Random bytes come through the Random port

**Status:** In review
**Tier:** 🟡 (changes a core port type and the server wiring; no owner, storage or auth behaviour change)
**Owner approval:** not required
**ADRs:** [0030](../../adr/0030-dependency-rule-and-composition-root.md)
**Not changing:** the uuid and fraction members, the owner-isolation rules, the invite token format.

## Problem

Random bytes were drawn from the global Web Crypto API in several server modules, so the Random port could not supply them and tests could not control them. The core port had no byte member, and the system implementation lived in `libs/core`, where the forbidden-API gate does not allow crypto.

## Goals

- The Random port gives bytes: `bytes({ length })`.
- The system implementation is an adapter in `apps/server`, built once in the composition roots.
- Random reaches the handlers through the existing `BrainDependencies` bundle and the `serveRequest` parameter, the same way the clock does.
- The adapter has a contract test that imports it directly.

## Non-goals

- Changing the operator token format or the digest comparison rules.

## Design

- `libs/core/src/random.ts`: `Random` gains `bytes`; `systemRandom` leaves core.
- `apps/server/src/adapters/random-adapter.ts`: `systemRandom()` returns the system Random.
- `index.ts` puts `systemRandom()` in `brainDependenciesOf`, so `BrainStore`, `e2e/worker.ts` and `test/worker-entry.ts` get it from the bundle.
- `serveRequest` takes `random` from `index.ts` and passes it to the OAuth handlers, invites, connection approval, connection capability, brain routing and the page nonce.
- Invite tokens and approval ids draw from `random.bytes`.
- `TimingSafeComparer` port in `libs/core`; its adapter `systemTimingSafeComparer` is in `apps/server`, threaded like random. The operator route compares digests through it.
- Test files and scripts use `test/system-random.ts`.

## Failure handling

None at runtime. A missing `random` is a type error at compile time.
