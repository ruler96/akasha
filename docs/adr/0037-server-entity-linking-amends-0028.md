# 0037. Server-side entity linking proposes edges with a hosted model behind a neutral port, and amends 0028

- Status: Accepted (feature direction); the spec and plan await the owner's review before code
- Date: 2026-12-22
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Amends: [ADR 0028](0028-hybrid-enrichment-imports-queue-and-reads-hint-the-client.md), section "Alternatives considered", row "Enrich on the server with an LLM at import", which was rejected by the owner at the time
- Inspired by: [ADR 0031](0031-provider-failures-are-outcomes-with-one-disposition-table.md) (provider failures are outcomes), [ADR 0032](0032-jev-spend-is-capped-per-owner-per-utc-day.md) (spend capped per owner per UTC day), [ADR 0035](0035-no-third-party-in-the-core.md) and [ADR 0036](0036-core-holds-no-storage-engine.md) (the core holds no vendor and no storage engine)

## Context

ADR 0028 rejected a server-side model at import: cost, and a model in the privacy path, with the client AI as the owner's chosen extractor. The imported queue of about 3,000 sources then drains only when a client reads each one. A benchmark of a hosted model on the owner's queue gave F1 0.56 and precision 0.84 for about US$1.46, with no broken responses. The owner now approves a server-side pass that proposes the links between named entities, reviewed by the owner before anything becomes confirmed.

## Decision

1. **The pass exists, and it is only proposals.** The server proposes entities and edges with evidence. Nothing becomes a confirmed relationship or a merged entity without the owner's review through the existing tools.
2. **Intimate and secret boxes stay on the client path.** The server never sends text from those boxes, and ADR 0028's `pending_enrichment` and `submit_enrichment` path is unchanged for them.
3. **The core holds a neutral port, not a vendor.** `EdgeExtractor` lives in `libs/core` with its enums and the pure rules. The hosted model is an adapter package that is the only code making the call, wired at the composition root, and registered in `libs/processors` with its disclosure.
4. **Idempotency by key.** The key is `(sourceId, content sha256, prompt version, model)`. A `done` key is never re-run or re-charged.
5. **Spend is capped per owner per UTC day in its own category** of the existing spend ledger: edge extraction has its own cap (US$2, `EDGE_DAILY_SPEND_LIMIT_USD`), separate from Jev's cap (ADR 0032). The total daily exposure is the sum of the caps, and the work resumes the next day without marking items failed.

## Alternatives considered

| Option | Pros | Cons | Why not |
| ------ | ---- | ---- | ------- |
| Keep ADR 0028 as it is; only the client path | No new cost, no new processor | The graph stays empty until a client reads each source | The owner approved the server pass |
| Vendor SDK in the core | Fewer packages | Breaks ADR 0035 | Rejected by ADR 0035 |
| Automatic merges from the model | Fewer reviews | False merges go unnoticed | Ambiguous matches are proposals |
| Second-pass verifier model | Higher precision | Cost and latency, not in the benchmark's chosen settings | Open question in the spec |

## Consequences

- A new processor is disclosed: the redacted text of eligible sources is sent to the hosted model's provider, with data collection denied.
- The core grows pure rules and a port; the adapter grows an HTTP client, a zod schema and the prompt.
- The queue is drained by a runbook command the owner runs; new intake is queued automatically.
- A new append-only migration adds the job state table.

## Evidence

Benchmark: F1 0.56, precision 0.84, 0 broken responses, about US$1.46 for 3,005 items; the prompt is the v1 prompt in the benchmark's scratch folder. The feature's tests are listed in [the test plan](../features/server-edge-extraction/test-plan.md).

## Revisit when

- The benchmark's verifier setting is confirmed (open question in the spec).
- Precision on the owner's review queue falls below the benchmark's.
- A second hosted provider is needed; the port already allows it.
