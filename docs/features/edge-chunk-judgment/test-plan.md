# Test plan: Edge extraction judges the kind of each chunk

Every checkbox states the input and the exact expected outcome. A ticked box carries evidence after `— evidence:` (commit hash, log path, counts).

## PR 0 (this PR): core types, red first

- [x] `libs/core/test/chunk-kind.test.ts` — input: the default policy; expected: exactly `code`, `template`, `technical-spec`, and never `unjudged`. — evidence: red run failed on `Cannot find module '../src/chunk-kind'`, then 10 of 10 passed after the implementation.
- [x] `isChunkKindIgnored` — `code` under the default → true; `conversation` → false; `code` under an empty policy → false.
- [x] `allSampleKindsIgnored` — all sampled kinds ignored → true; one not ignored → false; no samples → false.
- [x] `judgmentSampleIndexesOf` — 0 windows → none; 1 → `[0]`; 2 → `[0, 1]`; 5 → `[0, 2, 4]`; 6 → `[0, 2, 5]`.
- [x] `injectionSignalOf` — a chunk with a literal manipulation phrase → true; an ordinary sentence → false.
- [x] `owner-ignored-chunk-kinds.contract.test.ts` — the constant adapter reports the default, an empty list and a single kind exactly as given.

## PR A (storage, policy, filtered reads)

- [x] `libs/core/test/chunk-judgment-rules.test.ts` — effective kinds add `manipulation-attempt` when the injection signal fired, whatever the model kind; the winner is the full judgment when present, otherwise the sample, otherwise none; a source with 3 chunks skips the sample stage and 4 does not; an edge is hidden only when every origin is ignored, and an origin with any ignored effective kind counts as ignored; an edge with no origins is not hidden. — evidence: red run failed on the undefined `ChunkJudgmentStage`, then passed after implementation.

- [ ] Repository contract (fake and SQL): `save` then `find` with the same key returns the judgment; a second `save` with the same key is a no-op and does not duplicate.
- [ ] A judgment with another prompt version is not found for the current key.
- [ ] Migration: an existing edge gets `unjudged`; an existing owner gets the default policy; a row with no policy is an error at read time.
- [ ] Every edge-returning tool hides an edge whose origins are all ignored: `neighbors`, `path` (the walk does not use it), `relationship_timeline`, `person`, `brief` (proposed relationships), and `review_relationship` (refuses with the policy named). One test per tool, each asserting the edge is absent in the ignored state and present again after un-ignoring; the row count is unchanged in both states.
- [ ] An edge with one ignored origin and one read origin is shown in every tool above.
- [ ] Architecture gate: a call to a graph edge read (`neighborEdges`, `edgesBetween`, `reachedPath`, `edgesByIds`) outside the visibility filter is a violation, so a new tool cannot skip the filter.
- [ ] A manipulated chunk (`injectionSignal` true) of an ordinary kind is hidden when `manipulation-attempt` is ignored, and shown when it is not.

## PR B (extractor and prompt)

- [ ] Fake extractor: the prompt response parses into `{ kind, edges }`; a response without a known kind is an invalid response, retried once as today.
- [ ] Prompt version is bumped and the new version is in the unique key of the judgments.
- [ ] Real OpenRouter contract (owner key, run by hand): one chunk returns a kind from `ChunkKind` and edges that pass `keptEdgesOf`.

## PR C (two stages and the re-queue)

- [ ] A source whose three samples are `code`, `template`, `technical-spec` is `judged-skipped` and no full extraction call is made (fake extractor call count is 3, the sample count, and 0 full calls).
- [ ] A source with one `conversation` sample runs the full extraction on every chunk.
- [ ] Changing the policy so `code` is no longer ignored re-queues a `judged-skipped` source; its existing judgments are reused, and only chunks with no judgment under the current prompt version are read.
- [ ] Spend: both stages record their spend with the stage; the total is counted against the daily cap; a cap hit stops the run without a new read.
- [ ] Eligibility: code-shaped text, a `{{` placeholder and an injection phrase are eligible (the rules left eligibility); empty text and text above the ceiling are not.
- [ ] Injection signal: a flagged chunk is read; its proposals are stored; they are not visible as confirmed relationships.
- [ ] Sample and full judgments of one chunk coexist under the key with the stage; the winner is the full one.
- [ ] Short source (3 chunks) goes straight to the full stage: the fake extractor is called once per chunk and no sample call is made.
- [ ] Re-run is idempotent: the same source, the same policy and the same prompt version produce no second judgment and no second charge.

## PR D (backfill)

- [ ] Dry run: counts sources, chunks and the estimated US$ and writes nothing (row counts unchanged before and after).
- [ ] The backfill does not start without the owner's approval record in the run arguments.
