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

- [ ] Repository contract (fake and SQL): `save` then `find` with the same key returns the judgment; a second `save` with the same key is a no-op and does not duplicate.
- [ ] A judgment with another prompt version is not found for the current key.
- [ ] Migration: an existing edge gets `unjudged`; an existing owner gets the default policy; a row with no policy is an error at read time.
- [ ] `neighbors`/`path`/`relationship_timeline`/proposals: an edge of an ignored kind is hidden; after un-ignoring it is shown again; the row count is unchanged in both states.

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
- [ ] Re-run is idempotent: the same source, the same policy and the same prompt version produce no second judgment and no second charge.

## PR D (backfill)

- [ ] Dry run: counts sources, chunks and the estimated US$ and writes nothing (row counts unchanged before and after).
- [ ] The backfill does not start without the owner's approval record in the run arguments.
