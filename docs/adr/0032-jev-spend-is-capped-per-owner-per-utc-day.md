# 0032. Jev spend is capped per owner per UTC day in an append-only ledger

- Status: Accepted
- Date: 2026-12-21
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [ADR 0008](0008-boxes-and-relationships-inside-one-owner.md), [ADR 0031](0031-provider-failures-are-outcomes-with-one-disposition-table.md)

## Context

The server had no USD ceiling on Jev. A single import can fan out to many verifications, and the CLI only prints an estimate before sending (G4, G75). A cap must stop the spend without ever skipping verification silently: ADR 0031 says a budget hit is `BudgetExhausted`, which defers the work.

## Decision

- `libs/core/src/spend-ledger.ts` defines `SpendLedger` (`spentOn`, `record`) keyed by `SpendProvider` and a UTC day.
- `sqlSpendLedger` stores the totals in a `spend_ledger` table in the owner's object, added as an appended migration (ADR 0008 keeps the owner's data inside one object). `memorySpendLedger` is the fake.
- `withSpendCap` decorates `JevVerifier`. Before a verification it reads the day's total; at or above `JEV_DAILY_SPEND_CAP_USD` it returns `Failed{BudgetExhausted}` without calling Jev. After a `Decided` verdict it records that verdict's billed cost (`costUsd`, from the response usage).
- The media path maps `BudgetExhausted` to `BudgetExhaustedError`, which the extraction runner defers (ADR 0031). Verification sources report it as unavailable and store the item unverified, as for any failed verification.
- The ledger is per owner, because it lives in the owner's object. It is not a global counter.
- Embeddings are not capped in this change. The Workers AI embedder returns vectors without a cost, so there is no price to record yet.

## Consequences

- A failed or refused Jev call is not billed in the ledger, so the ledger slightly undercounts when a refusal retry or a transient retry is paid by the provider.
- The cap value is `JEV_DAILY_SPEND_CAP_USD` in `libs/core/src/constants.ts`. Its value is a placeholder until the owner sets one.

## Revisit when

- The embedder reports a cost, then add `EMBEDDING_DAILY_SPEND_CAP_USD` with the same decorator.
- A global budget is required, which needs a new ADR.
