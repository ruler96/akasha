# Plan: Edge extraction judges the kind of each chunk

**Spec:** [spec.md](spec.md)
**ADR:** [0040](../../adr/0040-ai-judges-chunk-kinds-owner-ignores-kinds.md)
**Tier:** 🔴
**Seam:** the edge extraction runner (`apps/server/src/edge-extraction-runner.ts`), the backlog, the graph reads and the proposal list.

## PR 0 (this PR): spec, ADR and core types

- ADR 0040 and this folder.
- `libs/core`: `ChunkKind`, `DEFAULT_IGNORED_CHUNK_KINDS`, `isChunkKindIgnored`, `allKindsIgnored`, `injectionSignalOf`; `OwnerIgnoredChunkKinds` port with a constant adapter and a contract test; `ChunkJudgment`, `ChunkJudgmentKey`, `ChunkJudgmentRepository`; `ChunkEdgeExtraction` and `ChunkEdgeExtractor`.
- Red first: `libs/core/test/chunk-kind.test.ts` and `owner-ignored-chunk-kinds.contract.test.ts` failed on the missing modules before the code existed.
- No adapter, no storage, no runner change. Eligibility and the regexes stay as they are until PR C.

## PR A: storage, policy and the filtered reads

- Migration: `owners.ignored_chunk_kinds` (explicit default on every row), `edge_chunk_judgments` table with the unique key including the stage, `edge_origins` (one row per edge and chunk), and the `unjudged` backfill of kind for existing edges.
- Store: `ChunkJudgmentRepository` in `libs/store-sqlite`, with the repository contract run against the fake and the SQL adapter.
- Policy: `set_ignored_chunk_kinds` owner-only tool; the value cached in the Durable Object with each MCP request, as the edge ceiling is.
- Reads: every edge-returning tool goes through the visibility filter (`neighbors`, `path`, `relationship_timeline`, `person`, `brief`, `review_relationship`); the architecture gate flags a graph edge read outside it. Tests assert hidden edges are still in the table.

## PR B: extractor, prompt and the real contract

- The prompt returns the kind and the edges per chunk; prompt version bumped; prompt text in `*.prompt.ts`; all prompt literals in constants.
- The OpenRouter adapter implements `ChunkEdgeExtractor`; the `data_collection: deny` setting is unchanged and asserted.
- Real OpenRouter contract test: a live check, run only with the owner's key, that the response parses into a kind and edges.

## PR C: two stages and the re-queue

- Judge every chunk, then full on the visible ones, in the runner; spend recorded by stage through the same ledger (C2, the sample stage is dropped).
- `judged-skipped` source status; the backlog re-queues them when the policy changes.
- Eligibility loses the code, template, technical-spec and injection regexes; the literal injection signal is recorded per chunk.

## PR D: judge-only backfill (after the owner's estimate)

- A dry run that counts sources, chunks and the estimated US$ and writes nothing.
- The backfill runs only after the owner approves the estimate. No deploy starts it.

## Dependencies and parallel work

- PR A and PR B start in parallel from this spec, once the owner has reviewed it. Both depend only on the core types of PR 0.
- PR C needs A and B.
- PR D needs C and an owner-approved estimate.
