# 0031. Provider failures are typed outcomes with one disposition table, and every provider call has a time and size bound

- Status: Accepted
- Date: 2026-12-21
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [ADR 0015](0015-media-text-extraction-as-durable-jobs.md), [ADR 0027](0027-transient-provider-errors-retry-with-jitter-and-the-owner-can-rerun-failures.md)

## Context

Provider failures leave the code in three shapes. The Jev verifier returns `null` when no key is set and throws on other errors (`libs/core/src/verifier.ts`). Media extraction retries only two classes (`apps/server/src/media-extraction-runner.ts`). The vector leg swallows every error into an unavailable status (`libs/core/src/hybrid-sources.ts`). A caller cannot tell a missing key from a rate limit, and a hung call has no bound except where someone remembered to add one.

## Decision

- `libs/core/src/provider-failure.ts` defines `ProviderFailureKind` with twelve members: `NotConfigured`, `Unauthorized`, `Rejected`, `RateLimited`, `ProviderDown`, `Timeout`, `Network`, `Oversized`, `Malformed`, `Truncated`, `QuotaExhausted`, `BudgetExhausted`.
- `FailureDisposition` has four members: `Degrade` (record a flag and continue), `Retry` (bounded, with backoff as in ADR 0027), `Defer` (to the next UTC midnight), and `Permanent` (fail with a reason). `dispositionOf({ kind })` is the default mapping: transient kinds retry, `BudgetExhausted` defers, and the rest are permanent. A caller whose table says `Degrade` (for example ingest for an unavailable verifier) maps that kind itself and documents the row in its own module.
- Ports return outcomes and do not throw across the boundary. A port's failure is a value with a kind.
- Every provider call runs under the shared deadline helper (`withProviderBudget`) with a named budget constant, and every provider body is read with `readBoundedText` (`libs/core/src/bounded-body.ts`) with a named byte cap. The budget and cap constants live in `constants.ts` of the module that owns the provider.
- A missing key is `NotConfigured`. It is never `null` and never a silent skip.
- A malformed provider response is `Malformed`. The default is `Permanent`; a caller that needs a bounded retry maps it to `Retry` in its own table.
- The pinned model identifier of a provider is a constant with a one-line `// NB ADR 0030` pointer.

## Alternatives considered

| Option | Pros | Cons | Why not |
| ---- | ---- | ---- | ---- |
| Keep throwing and catch at each caller | No new type | Each caller invents its own classes, and some swallow every error | The swallow is how a missing key looked like a skipped verification |
| Return `null` for every failure | Simple | Loses the reason, so the owner cannot act on it | Same problem as today |
| One retry rule for all providers | Less code | Rate limits, outages and bad input need different responses | The disposition table is the single place to change |

## Decision record: G9 (split parts verify only when asked)

Closed as won't change. The audit proposed that split parts verify with Jev only when the caller asks. Jev is always on in every box, by the owner's rule, so split parts keep verifying and no flag is added. The behaviour of `media-text-split.ts` is unchanged by this ADR.

## Consequences

- A change to a disposition is a code change in one table, and the tests of each caller pin its rows.
- A new failure class needs a new enum member, a row in the disposition map and a test; the compiler finds the missing row.
- Changing the Jev decision rule is a 🔴 change under `AGENTS.md`; this ADR does not change that rule.

## Evidence

- `libs/core/test/provider-failure.test.ts` pins the twelve kinds and the default dispositions.
- `libs/core/test/bounded-body.test.ts` pins the byte cap, including a body split across chunks.

## Revisit when

- A provider adds a failure class that none of the twelve kinds describes.
- The default disposition for `Malformed` proves wrong in production.
