# 0032. Jev spend is capped per owner per UTC day in an append-only ledger

- Status: Accepted
- Date: 2026-12-21
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [ADR 0008](0008-boxes-and-relationships-inside-one-owner.md), [ADR 0031](0031-provider-failures-are-outcomes-with-one-disposition-table.md)

## Context

The server had no USD ceiling on Jev. A single import can fan out to many verifications, and the CLI only prints an estimate before sending (G4, G75). A cap must stop the spend without ever skipping verification silently: ADR 0031 says a budget hit is `BudgetExhausted`, which defers the work.

## Decision

- `libs/core/src/spend-ledger.ts` defines `SpendLedger` (`spentOn`, `record`) keyed by `SpendProvider` and a UTC day. `memorySpendLedger` is the fake; `sqlSpendLedger` stores the totals in a `spend_ledger` table in the owner's object, added as an appended migration (ADR 0008).
- Every paid call is recorded, one ledger entry per call: each request sent to Jev, including a refusal retry and a transient retry. `runJev` reports each call through a `PaidCallRecorder`. A call that returns an answer records the billed cost from its usage. A call that fails records `JEV_CALL_ESTIMATED_COST_USD`, a conservative price for a maximum-size input, because the failure carries no usage.
- `paidCallRecorderOf({ ledger, provider, clock })` turns that recorder into a ledger write on the current UTC day.
- `withSpendCap` decorates `JevVerifier`. Before a verification it reads the day's total; at or above `JEV_DAILY_SPEND_CAP_USD` it returns `Failed{BudgetExhausted}` without calling Jev.
- The media path maps `BudgetExhausted` to `BudgetExhaustedError`, which the extraction runner defers (ADR 0031). Verification sources report it as unavailable and store the item unverified, as for any failed verification.
- The ledger is per owner, because it lives in the owner's object. It is not a global counter.
- `JEV_DAILY_SPEND_CAP_USD` is 2 USD per owner per UTC day, per the owner.
- Embeddings are not capped in this change. A follow-up caps them with a cost estimate from input tokens.

## Consequences

- Refusal and transient retries are billed in the ledger, so the ledger does not undercount paid calls.
- Failed calls are billed at the estimate, so the ledger can overcount a failed call compared with what the provider bills.
- A verification started just under the cap can finish above it by up to the cost of its own calls. The next verification then defers.

## Revisit when

- Embedding spend is capped in the follow-up (`EMBEDDING_DAILY_SPEND_CAP_USD`).
- A global budget is required, which needs a new ADR.
