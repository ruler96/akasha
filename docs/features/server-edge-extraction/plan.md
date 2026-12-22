# Plan: Server-side entity linking (edges) with a hosted model

**Spec:** spec.md
**Tier:** 🔴
**Seam:** the intake of a source (after it is written and queued) and the review tools that already accept relationships and merges.
**Assumptions (decided, owner can override):**

- The benchmark settings are the production settings (model, prompt v1, request options). No verifier pass.
- Relations, labels and the zod response shape are the benchmark's.
- The idempotency key includes the prompt version, so a prompt change re-runs every source once.
- Sources in intimate or secret boxes never reach the adapter; the check is in core, before the port is called.
- The adapter is the only package that imports a vendor SDK or calls `openrouter.ai`.

## PR split

Each PR is green on its own and merges in order. Red tests come first in their own commit where applicable.

| PR | Scope | Depends on |
| -- | ----- | ---------- |
| P0 | This docs PR: spec, plan, test plan, ADR 0037 amending 0028, the index row. | none |
| P1 | `libs/core`: the neutral port `EdgeExtractor`, the enums, the pure rules (eligibility, redaction, windows, rule filter, placeholder list, entity resolution, edge merge, proposal state), the job state machine, and their unit tests with a fake extractor. Vendor-neutral by construction. | P0; track-t's vendor-name gate (#171) |
| P2 | Schema: one append-only migration with `edge_jobs` (durable job state) and its indexes. Core statements in the current graph style, in the same file family as the existing graph statements. Migration test. | P1 |
| P3 | `libs/edge-extractor-openrouter`: the adapter (fetch with timeout, zod, strict `json_schema`, the request options, the pt-BR prompt module), with unit tests against a fake `fetch`, and the opt-in live contract test (`test:live`, US$0.01 cap, skipped without the key). | P1 |
| P4 | `apps/server`: the runner (durable jobs, bounded concurrency, backoff through Pause, Clock and Random, daily cap through the spend ledger, stale reclaim), the trigger after intake, `extraction_status` counts, the runbook command. Composition root wires the P3 adapter. `libs/processors` entry and README disclosure. | P2, P3 |
| P5 | e2e against wrangler dev with a fake adapter at the wiring: the flow, the crash and resume, the idempotency (run twice). | P4 |

## Ports

| Port | Owner | Implemented by |
| ---- | ----- | -------------- |
| `EdgeExtractor` | `libs/core` | `libs/edge-extractor-openrouter` (P3), a fake in tests |
| `EdgeGraphReader` (exact name and alias lookup, similarity candidates) | `libs/core` | `apps/server` through the brain store |
| `EdgeWriter` (entities, edges, evidence, proposals) | `libs/core` | `apps/server` through the brain store |
| `Pause`, `Clock`, `Random` | existing core ports | existing adapters |
| Spend ledger | existing `libs/core/src/spend-ledger.ts` | existing |
| bge-m3 embedding | existing `@cf/baai/bge-m3` through the server's existing embedding port | existing |

## Schema changes (append-only)

- Migration `edge_jobs`: `id`, `source_id`, `content_sha256`, `prompt_version`, `model`, `state` (enum), `attempts`, `last_error`, `cost_usd`, `started_at`, `updated_at`, with a unique index on `(source_id, content_sha256, prompt_version, model)`, and an index on `(state, updated_at)` for the reclaim and the progress read.
- No existing migration changes.
- Proposals use the existing edge review status if the open question answers (a); otherwise a new `edge_proposals` table in the same migration (decided in P2).

## Sequencing

P0 first, owner review. Then P1 and P3 can proceed in parallel once P1's port is merged (P3 only needs the port). P2 after P1. P4 after P2 and P3. P5 last. The track-v move of graph SQL (ADR 0036) receives the list of new statements from P2 before P2 merges.

## Steps

### P0

- [ ] **Step 1:** spec, plan, test plan, ADR 0037, index row. Owner review.

### P1

- [ ] **Step 2:** red tests for each rule in core: eligibility (empty, code, spec, template, intimate, secret, injection), redaction (CPF, CNPJ, phone, long digit run, short number kept), windows (29,999 / 30,000 / 30,001 characters; overlap 200), rule filter (literal evidence, placeholder, self-link), entity resolution (exact, alias, similarity above and below threshold, ambiguous), edge merge (same triple from two sources adds evidence), proposal state.
- [ ] **Step 3:** implement the rules and the port until the red tests pass.

### P2

- [ ] **Step 4:** red migration test (table, unique key, states, reject a duplicate key).
- [ ] **Step 5:** migration and core statements; track-v receives the statement list.

### P3

- [ ] **Step 6:** red adapter tests with a fake fetch: valid response, invalid JSON (one retry), timeout, 429 with Retry-After, 5xx, request options present, key never logged.
- [ ] **Step 7:** adapter and the prompt module (pt-BR, verbatim v1 text as constants).
- [ ] **Step 8:** live contract test, skipped without `OPENROUTER_API_KEY`, capped at US$0.01.

### P4

- [ ] **Step 9:** red runner tests: pending to running to done, broken response then failed with the reason, daily cap stops and keeps items pending, stale running job reclaimed, backoff uses Pause and Clock, concurrency never above the constant.
- [ ] **Step 10:** runner, trigger after intake, progress in `extraction_status`, runbook command, processor entry and README disclosure.

### P5

- [ ] **Step 11:** e2e with fake adapter: intake, extraction, proposals visible, idempotency (second run: zero new rows, zero cost), crash mid-run then resume.

## Failure modes

- **False merges.** A proposal is never applied automatically; ambiguous matches are proposals; the owner reviews. Risk accepted by the spec.
- **Cost drift.** The cost is read from the response (`usage.cost`), summed per job, and checked against the daily cap before each request. A request that would exceed the cap is not sent.
- **Privacy.** Only eligible, redacted text is sent; intimate and secret boxes never reach the adapter; `data_collection` is denied at the provider. The processor registry names the host and the data.
- **Prompt injection in sources.** Sources with the injection flag are not eligible. The evidence check keeps every edge tied to a literal span of the text.
- **Queue size.** About 3,000 items at the benchmark's cost. The backlog command is paged by the daily cap; the owner runs it.
- **Model change.** A new model or prompt version changes the key; old `done` rows are kept, and a re-run is an explicit command, never automatic.
- **Storage limit.** Each window is at most 30,000 characters; the job state rows are small; no whole-brain load.
