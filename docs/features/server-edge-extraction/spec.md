# Server-side entity linking (edges) with a hosted model

**Status:** In review
**Tier:** 🔴
**Owner approval:** feature direction approved by the owner (2026-12-22); spec and plan pending owner review
**ADRs:** [0037](../../adr/0037-server-entity-linking-amends-0028.md) (amends [0028](../../adr/0028-hybrid-enrichment-imports-queue-and-reads-hint-the-client.md)); [0039](../../adr/0039-owner-chosen-edge-extraction-ceiling.md) (the owner's edge ceiling, default `personal`)
**Not changing:** sources above the owner's edge ceiling keep the client-side path (`pending_enrichment` / `submit_enrichment`), and the ceiling defaults to `personal` (ADR 0039); the Jev verifier; the search index; the `review_relationship` and `merge_entities` tools.

## Problem

ADR 0028 left imported sources waiting for a client AI to extract people, relationships and facts. Most of the owner's graph therefore stays empty until someone reads each source with an AI, and the queue of about 3,000 items drains only when a client happens to read them.

The owner approved a server-side pass: a hosted model reads each eligible text once and proposes the links between named entities (person, company, brand, place). The proposals wait for the owner's review. Benchmark result (decided, not repeated here): model `qwen/qwen4-35b-a3b` through OpenRouter; F1 0.56, precision 0.84, 0 broken responses, about US$1.46 for the 3,005-item queue.

## Goals

1. Every eligible source of the owner's gets its links proposed once, without a client AI in the loop.
2. Every proposal is reviewable: nothing becomes a confirmed relationship or a merged entity without the owner's review.
3. Re-running never duplicates an entity, an edge or its evidence, and never charges twice for the same work.
4. A crash, a redeploy, a timeout or a rate limit resumes the work; no item is reported done without its edges processed.
5. Spend is capped per owner per UTC day, and the work stops cleanly at the cap and resumes the next day.
6. The core knows no vendor. The hosted model is one adapter behind a port, wired at the composition root.

## Non-goals

- A second-pass verifier model (the benchmark's `verifier` option). Not in this feature; see the open question.
- Extraction for intimate and secret sources unless the owner raises the edge ceiling (ADR 0039). Those keep the client path otherwise.
- Automatic merges of entities. Ambiguous matches become proposals.
- Changing the prompt's relations or the benchmark's scoring.
- Any deploy, any secret set by the implementer.

## Design

### Pipeline

1. **Eligibility** (core, pure): a source is eligible when its text is not empty, it is not code, a spec, a template or an export of the owner's own tooling, its sensitivity is not above the owner's edge ceiling (ADR 0039, default `personal`), and it has no injection flag. Eligibility is decided per source, once per content hash.
2. **Redaction** (core, pure, before the port): CPF, CNPJ, phone numbers and digit runs of 8 or more characters are replaced by a fixed token. The port receives the redacted text.
3. **Windows** (core, pure): text over `EDGE_WINDOW_MAX_CHARACTERS` (30,000) is split into windows of 30,000 characters with `EDGE_WINDOW_OVERLAP_CHARACTERS` (200) overlap, and the edges of all windows are merged.
4. **Extraction** (port `EdgeExtractor`): one call per window, returning `{edges, costUsd}` or a failure. The adapter validates the response with zod. One retry on a broken or invalid response, then the item is `failed` with the reason.
5. **Rule filter** (core, pure): drop an edge whose evidence is not a literal substring of the window, whose `from` or `to` is a placeholder (ele, ela, eles, elas, você, vocês, nós, a gente, sócio, sócia, cliente, usuário, pessoa), or whose `from` and `to` are the same entity.
6. **Entity resolution** (core, pure over the graph read through a port): exact name or alias match first; then bge-m3 similarity above `EDGE_ENTITY_SIMILARITY_THRESHOLD`; an ambiguous match (more than one candidate above the threshold) becomes a merge proposal; no match creates an entity.
7. **Edge merge** (core, pure): the same (from, to, relation) found in another source adds evidence to the existing edge and does not create a second one.
8. **Proposal**: every new edge and every merge is stored as a proposal awaiting review, through the existing review tools.

### Idempotency

The key of a job is `(sourceId, contentSha256, promptVersion, model)`, with `promptVersion = 'v1'` and `model = qwen/qwen4-35b-a3b`. A job with a key that is `done` is never run again and never charged again. Entities, edges and evidence are written with the source as the origin, so a second run with the same key produces zero new rows and zero cost.

### Durable job state

A job row per key: `pending`, `running`, `done`, `failed`, with `attempts`, `last_error`, `cost_usd`, `started_at` and `updated_at`. A `running` job older than `EDGE_JOB_STALE_MILLISECONDS` is reclaimed. Progress reads from these rows in `extraction_status`: counts per state, spend today, the last errors.

### Resilience

- Timeout per request (`EDGE_REQUEST_TIMEOUT_MILLISECONDS`).
- 429 and 5xx: bounded exponential backoff through the existing Pause, Clock and Random ports. No sleep.
- Concurrency bounded by `EDGE_CONCURRENCY`.
- Daily spend cap in its own spend category of the ledger (`EDGE_DAILY_SPEND_CAP_USD`, per owner per UTC day; US$2 in every environment), separate from Jev's cap (ADR 0032). The total daily exposure is the sum of the caps. At the cap the job stops, the items stay `pending`, and they resume the next UTC day.

### Triggers

- Automatic: a source is queued for extraction after intake, when it becomes eligible.
- Backlog: a runbook-named command drains the queue. The owner runs it.

### Interfaces

Core (no vendor name):

```ts
export type EdgeExtraction = { edges: ExtractedEdge[]; costUsd: number };
export type EdgeExtractionFailure = { reason: EdgeExtractionFailureReason };
export interface EdgeExtractor {
  extract({ text, language }: { text: string; language: string }): Promise<EdgeExtraction | EdgeExtractionFailure>;
}
```

`ExtractedEdge` is `{ from, relation, label, to, evidence }`, with `relation` a core enum. `EdgeExtractionFailureReason` is a core enum: `Timeout`, `RateLimited`, `Unavailable`, `InvalidResponse`, `BudgetExhausted`.

Adapter package `libs/edge-extractor-openrouter`: the only code that calls the network for this feature. It holds the pt-BR prompt module (the benchmark prompt verbatim, with the relations list and the limits as constants), the request options (`provider: {data_collection: 'deny', require_parameters: true}`, `reasoning: {effort: 'low'}`, `usage: {include: true}`), the zod schema, and the strict `json_schema` response format.

### Processor registration

`libs/processors`: a new `ExternalProcessor` entry with host `openrouter.ai`, the adapter files, the data it receives (the redacted text of eligible sources, capped at 30,000 characters per request window), and the README disclosure that data collection is denied.

### Failure handling

| Failure | Disposition |
| ------- | ----------- |
| Broken or invalid JSON | one retry; then `failed` with `InvalidResponse` |
| Timeout | backoff and retry up to the attempt limit; then `failed` with `Timeout` |
| 429 or 5xx | backoff; the job stays `pending` with the reason until the limit |
| Daily cap reached | stop; items stay `pending`; no `failed` |
| Crash or redeploy | the `running` job is reclaimed after `EDGE_JOB_STALE_MILLISECONDS` |
| No text, or ineligible | not queued, or `done` with no edges and the reason recorded |

### Client extraction (free)

The owner's own MCP client can do the extraction with its own model, at no server cost:

- `edge_jobs_claim` `{limit}` (1 to 10) leases the oldest pending jobs. A lease sets the job `running` with a lease id, so the runner does not pick it up. The reply gives each job its window count, the owner's ignored kinds and the instructions (the server's chunk edge prompt, plus the submit contract). The text is not in the claim: a claim of a long source would be far larger than a tool result can carry.
- `edge_jobs_window` `{jobId, leaseId, index}` reads one window as untrusted text, so each reply stays one window long. Refused like the submit when the lease is not this one or has expired.
- `edge_jobs_submit` `{jobId, leaseId, model, windows: [{index, kind, edges}]}` sends one answer per window, all at once. The edges pass the same parser and grounding as the OpenRouter answers, and the ones that fail count as rejected. The judgments, the edges (origin model = `model`), the rejections and the `done` state are written in one commit. A window of an ignored kind takes no edges, and a job whose windows are all ignored ends `judged_skipped`, as in the runner.
- A submission whose edges are all ungrounded, and more than `EDGE_CLIENT_ALL_UNGROUNDED_MINIMUM_EDGES`, is refused with nothing saved, and the job goes back to `pending`.
- Refused, with nothing saved: a job that is not leased, a lease that is not the job's, a lease past `EDGE_JOB_STALE_MILLISECONDS` (the job goes back to `pending`), a source that changed or is no longer eligible, and a submission missing, repeating or inventing a window.
- `edge_extraction_rerun` with scope `ungrounded-client` queues again the finished client jobs with no cost, no edges and only ungrounded rejections. It deletes their rejections and their unoriginated full judgments, so the runner extracts them again.
- The lease lasts as long as the stale window, so a client that vanishes is reclaimed by the runner's stale reset like a crashed run.

## Open questions → answers

| Question | Options | Owner's answer | Date |
| -------- | ------- | -------------- | ---- |
| The benchmark's `verifier` option: was the 0.56 F1 measured with a second-pass verifier? | (a) no verifier, the spec above; (b) verifier added as a second call | pending | |
| Where the placeholder list lives | (a) core constants, because the rule filter is core; (b) the adapter, as the team lead wrote | pending | |
| Daily cap: a separate US$2 for this feature, or shared with Jev's cap (ADR 0032) | (a) separate ledger category; (b) shared | decided: (a) separate category, total exposure is the sum of caps (team lead, 2026-12-22) | |
| bge-m3 threshold value | (a) calibrated on the gold set before merge; (b) owner picks a value | pending | |
| Pending proposals: existing `edges` rows with a review status, or a new table | (a) existing; (b) new `edge_proposals` | pending | |

## Test strategy summary

Red tests first for every core rule. Unit tests with a fake extractor for the whole pipeline. An e2e against wrangler dev with a fake adapter at the wiring. A live contract test against OpenRouter capped at US$0.01, opt-in and skipped without the key. An idempotency test (run twice: zero new rows, zero extra cost). A crash and resume test. See [test-plan.md](test-plan.md).
