# Edge extraction judges the kind of each chunk

**Status:** In review
**Tier:** 🔴
**Owner approval:** direction approved by the owner (2026-12-23); the design is ADR 0040. This spec and plan await review before PR A starts.
**ADRs:** [0040](../../adr/0040-ai-judges-chunk-kinds-owner-ignores-kinds.md) (amends [0039](../../adr/0039-owner-chosen-edge-extraction-ceiling.md), decision 1, and the eligibility rule of [server edge extraction](../server-edge-extraction/spec.md))
**Not changing:** the owner's edge ceiling (ADR 0039) and its default; the OpenRouter provider settings (`data_collection: deny`, `require_parameters: true`); the daily spend cap of US$2; the review of proposals; the search index; the literal injection phrases.

## Problem

Today a source is either read whole or skipped whole. `isEligibleForEdges` drops a source when at least 30% of its lines look like code, when it has one `{{` placeholder, when it has a `"$schema"` or `openapi:` marker, or when it has an injection phrase. One pasted snippet can hide a conversation in the same source, and a conversation that quotes a template is dropped. The owner cannot see or change these decisions, and a manipulated source can avoid the words the rules match.

The owner asked for the model to judge the kind of each piece of text, keep that judgment, and let the owner choose which kinds get no edges, with nothing deleted and no cost paid twice.

## Goals

1. Each chunk of a source (a window cut by `textWindowsOf`) gets one kind from the model, with its edges, in one call.
2. The judgment is stored, so a chunk is never judged or charged twice for the same prompt version.
3. Every edge knows the chunk it came from, and therefore that chunk's kind.
4. The literal injection phrases stay as a second signal per chunk. A flagged chunk is still read, and its proposals still wait for the owner.
5. The owner chooses which kinds are ignored. Ignoring hides edges from graph reads and proposals. Un-ignoring brings them back with no new reading and no cost.
6. A source whose chunks are all ignored kinds is judged and skipped, without the full extraction. Changing the policy re-queues the skipped sources that are no longer all ignored.
7. Both stages count against the same spend cap, recorded by stage.

## Non-goals

- Judging the roughly 1,000 sources already read. That is a separate backfill (see below) and needs an owner-approved cost estimate first.
- A per-box or per-source policy (ADR 0040 reopen condition).
- Any change to what the model is allowed to propose; the relations and the review stay as they are.
- Any deploy, or any secret set by the implementer.

## Design

### Kinds

`ChunkKind` (in `libs/core/src/chunk-kind.ts`): `conversation`, `personal-note`, `legal`, `financial`, `code`, `template`, `technical-spec`, `agent-prompt`, `manipulation-attempt`, `other`, and `unjudged`. `unjudged` marks edges written before this feature. The migration sets it explicitly on existing edges; it is never null.

The default ignored set is `code`, `template`, `technical-spec`. It is written explicitly on every owner row. `unjudged` is never ignored by default.

### Policy

`OwnerIgnoredChunkKinds` port (`libs/core/src/owner-ignored-chunk-kinds.ts`): `current(): Promise<ChunkKind[]>`. Like the edge ceiling, the value is stored on the directory record, cached in the owner's Durable Object storage with each MCP request, and read through the port. Nothing reads a missing value as a default: a missing policy is an error.

Every tool that returns an edge goes through one visibility filter, and an edge of an ignored kind is hidden from all of them:

| Tool | Returns | Treatment |
| ---- | ------- | --------- |
| `neighbors` | accepted edges of an entity | hidden when all origins are ignored |
| `path` | the chain of accepted edges between two entities | the walk never uses a hidden edge |
| `relationship_timeline` | accepted edges between two entities | hidden when all origins are ignored |
| `person` | the relationships of an entity in its view | hidden when all origins are ignored |
| `brief` | `pending.proposedRelationships` | proposals with all origins ignored are not listed |
| `review_relationship` | accepts or rejects a proposal | refuses a hidden proposal with the policy named; the owner un-ignores the kind to review it |
| `identity_of`, `link_identity` | owner-made identity links between entities | not extracted edges and carry no chunk origin, so unchanged |

Hiding is a filter at read time. No row is deleted, and un-ignoring makes the edges visible again. A new tool that returns edges must join the filter; the architecture gate fails on a graph edge read that does not go through the filter (test plan, PR A).

### Judgment

Per chunk, the stored judgment (`ChunkJudgment` in `libs/core/src/chunk-judgment.ts`):

| Field | Meaning |
| ----- | ------- |
| `sourceId`, `windowIndex` | the chunk |
| `windowSha256` | the hash of the window's text |
| `kind` | the `ChunkKind` the model gave |
| `injectionSignal` | the literal rule fired on this chunk |
| `model`, `promptVersion` | what produced it |
| `judgedAt` | when |

Unique on `(sourceId, windowIndex, windowSha256, promptVersion)`. `ChunkJudgmentRepository` is the port; its storage is PR A.

An edge can come from several chunks, of the same source or of others. The origins are stored in an `edge_origins` table (one row per edge and chunk: edge id, source id, window index), so an edge keeps all of them. Its kinds come from the winning judgment of each origin, never stored on the edge.

An edge is hidden only when every origin is ignored. An origin counts as ignored when any of its effective kinds is ignored.

`ChunkJudgmentStage` is `sample` (judge-only, every chunk) or `full` (kind and edges, visible chunks). The judgment key includes the stage, so both can exist for one chunk. The winning judgment of a chunk is the full one when it exists, otherwise the sample one (`winningJudgmentOf`).

`effectiveKindsOf(judgment)` is the model kind, plus `manipulation-attempt` when the literal injection signal fired. The policy reads the effective kinds, so a manipulated chunk is hidden under the policy for `manipulation-attempt` whatever kind the model gave it.

### Extraction call

`ChunkEdgeExtractor.extract({ text, language })` returns `{ kind, edges, costUsd }` or a failure. The model answers with the kind and the edges in one response. The same failure reasons as today apply.

### Judge every chunk, then extract the visible ones

- **Judge, every chunk.** The cheap kind judge (`ChunkKindJudge`) reads each chunk and returns only its kind. The judgment is stored with stage `sample` (judge-only). A chunk is visible when its effective kinds are not all ignored (`allKindsIgnored`).
- **Full, visible chunks only.** `ChunkEdgeExtractor` reads each visible chunk that has no full judgment, and returns the kind and the edges. The judgment is stored with stage `full`.
- **Skipped.** A source whose chunks are all ignored is `judged-skipped`. No full extraction runs.
- **Un-ignore.** Chunks that became visible get a full extraction; chunks already judged are not read again.
- **One commit per chunk, not per source.** A chunk's judgment, its edges and their origins are written in one unit of work. A crash between chunks leaves the chunks already written, and the next slice judges the rest again. Replays add no edges and no origins. Known gap, by design: no single commit covers a whole source.
- **Benchmark numbers (team, 2026-12).** Judging every chunk costs about US$0.001 more per 300 chunks than the three-sample stage, and loses no source: 15 of the 22 sources that the three-sample stage skipped had a visible chunk. This is why the sample stage is dropped.

When the owner changes the policy, the backlog re-queues the `judged-skipped` sources that are no longer all ignored. Their stored judgments are reused.

The backlog also reports `byJudgedKind`: for each judged kind, how many chunks are visible and how many are ignored. Each chunk counts once, under its winning judgment (the full stage when it exists, otherwise the sample). A chunk with an injection signal counts as ignored when either its kind or `manipulation-attempt` is ignored, as in the visibility rule.

### Eligibility

Eligibility keeps two rules: the text is not empty, and the owner's edge ceiling holds. The code, template, technical-spec and injection regexes leave `isEligibleForEdges`. Their replacements are the model's kind and the literal injection signal per chunk.

### Injection signal

`injectionSignalOf({ text })` applies `INJECTION_PATTERNS` to the normalized chunk text, as the sensitivity rule does today. A flagged chunk is read, its proposals are stored, and they wait for the owner's review like every proposal. The signal is recorded on the judgment and is visible to the owner. Its effect on what is shown is the effective kinds above.

### Spend

Both stages call the spend ledger with the stage recorded (`sample` or `full`). The daily cap is `EDGE_DAILY_SPEND_CAP_USD` (configuration), counted on the owner's local day; the total cap is `EDGE_TOTAL_SPEND_CAP_USD` (configuration).

### Backfill (outside this feature)

The sources read before this feature get `unjudged` edges and no judgment. A backfill judges their chunks in the same two stages. It runs only after the owner approves a cost estimate (number of sources, chunks, and the estimated US$ at the current prices). It is not started by a deploy.

## Failure handling

- A failed judgment or extraction leaves the chunk without a judgment, so the next run tries it again. The spend already recorded for a failure is not refunded, and it is counted.
- A duplicate judgment for the same key is a no-op, never a second charge.
- A policy read that fails aborts the run before any spend, so a missing policy cannot silently read everything.
- A chunk flagged by the injection signal is never dropped; its judgment says so.

## Open questions → answers

| Question | Options | Owner's answer | Date |
| -------- | ------- | -------------- | ---------- |
| Ignore kinds per box? | per owner, per box | per owner (ADR 0040) | 2026-12-23 |
| Judge the sources already read now? | now, after an estimate | only after an owner-approved estimate | 2026-12-23 |
| Hide or delete ignored edges? | hide, delete | hide; nothing is deleted | 2026-12-23 |

## Test strategy summary

Core unit tests first (kinds, samples, the injection signal, the policy port contract), then storage contracts (PR A), then the extractor against a fake and against the real OpenRouter contract (PR B), then the two stages and the re-queue (PR C), then the backfill's dry run and its estimate (PR D). Details in [test-plan.md](test-plan.md).
