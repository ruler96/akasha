# 0031. Provider failures are typed outcomes with one disposition table, and every provider call has a time and size bound

- Status: Accepted
- Date: 2026-12-21
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [ADR 0015](0015-media-text-extraction-as-durable-jobs.md), [ADR 0027](0027-transient-provider-errors-retry-with-jitter-and-the-owner-can-rerun-failures.md)

## Context

Provider failures leave the code in three shapes. The Jev verifier returns `null` when no key is set and throws on other errors (`libs/core/src/verifier.ts`). Media extraction retries only two classes (`apps/server/src/media-extraction-runner.ts`). The vector leg swallows every error into an unavailable status (`libs/core/src/hybrid-sources.ts`). A caller cannot tell a missing key from a rate limit, and a hung call has no bound except where someone remembered to add one.

## Decision

- `libs/core/src/provider-failure.ts` defines `ProviderFailureKind` with twelve members: `NotConfigured`, `Unauthorized`, `Rejected`, `RateLimited`, `ProviderDown`, `Timeout`, `Network`, `Oversized`, `Malformed`, `Truncated`, `QuotaExhausted`, `BudgetExhausted`.
- `FailureDisposition` has four members: `Degrade` (store the item with a flag and continue), `Retry` (bounded, with backoff as in ADR 0027), `Defer` (to the next UTC midnight or the next budget window), and `Permanent` (fail with a reason).
- The disposition depends on the consumer, not only on the kind. `dispositionOf({ consumer, kind })` reads one table per `ProviderConsumer`: `Verification` (Jev), `Extraction` (media jobs) and `Embedding` (search). [ADR 0003](0003-jev-flags-never-changes-data-the-floor-only-rises.md) and the owner's rule that nothing is dropped mean verification never drops data. `Rejected`, `Oversized` and `Truncated` store the source unverified with a flag at once. `RateLimited`, `ProviderDown`, `Timeout`, `Network` and `Malformed` retry, bounded by the job's attempts, and degrade when the attempts run out. `BudgetExhausted` and `QuotaExhausted` defer: the spend cap and the daily allocation wait for their window and never silently skip verification. Only `NotConfigured` and `Unauthorized` are `Permanent`, because they are configuration faults that retrying cannot cure.
- `Extraction` retries transient kinds and malformed output, defers quota and budget exhaustion to the next window (ADR 0015), and fails `Rejected`, `Oversized` and `Truncated` permanently.
- `Embedding` degrades every runtime failure, so search still answers from the lexical leg; configuration is `Permanent`.
- A missing key is `NotConfigured`. It is never `null` and never a silent skip.
- A malformed provider response is `Malformed`. Verification degrades it, and extraction retries it a bounded number of times before it fails.
- The pinned model identifier of a provider is a constant with a one-line `// NB ADR 0031` pointer.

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

- `libs/core/test/provider-failure.test.ts` pins the twelve kinds and the disposition of each consumer.
- `libs/adapter-support/src/bounded-text.test.ts` pins the byte cap, including a body split across chunks.

## Revisit when

- A provider adds a failure class that none of the twelve kinds describes.
- A consumer's table proves wrong in production, or a new consumer appears.
