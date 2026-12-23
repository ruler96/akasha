# Chunk-kind judgment benchmark

This page measures the chunk-kind judge used by the edge extraction. It answers two questions: does a cheap judge on one or three chunks of a source classify its kind as well as the full extractor, and does the sample rule hide chunks that should be extracted. Only aggregate numbers are published. The corpus is synthetic and fictional, and the page has no chunk text.

Read the caveat first. The corpus is easy, so the accuracy here overestimates the real case.

## Setup

- **Corpus:** 300 synthetic pt-BR chunks, 60 sources of 5 chunks each. Hard cases were built in on purpose: a code snippet inside a personal note, a `$schema` in the middle of a conversation, a conversation about building agents that mentions "system prompt", a real injection-style manipulation attempt, and sample-trap sources where code sits at the sampled indexes 0, 2 and 4 and a visible kind sits at 1 and 3.
- **Answer key:** two independent Sonnet labelers agreed on 298 of 300 chunks (99.3%). An Opus tie-break settled the 2 disagreements, both as personal-note. Kind counts: code 67, personal-note 42, conversation 30, manipulation-attempt 30, legal 26, technical-spec 25, agent-prompt 25, financial 21, template 21, other 13.
- **Judge:** `openRouterChunkKindJudgeOf`, one call per chunk, model `qwen/qwen4-35b-a3b`.
- **Full extractor:** `openRouterChunkEdgeExtractorOf`, one call per chunk, returning the kind and the edges in one response.
- **Ignored kinds:** code, template and technical-spec (`DEFAULT_IGNORED_CHUNK_KINDS`). A chunk is visible when its kind is not ignored.

## Judge against the answer key

| Measure | Value |
| --- | --- |
| Accuracy (failures count as wrong) | 297 of 300 (0.99) |
| Judge failures | 1 (`InvalidResponse`, a legal chunk, counted as Unjudged, never ignored) |
| Errors | 2 other chunks judged personal-note |
| Personal-note precision | 0.955 |
| Legal recall | 0.962 (25 of 26) |
| Other recall | 0.846 (11 of 13) |
| Median latency per call | 583 ms (p90 985 ms) |
| Judge cost, 300 calls | US$ 0.0099 (US$ 0.000033 per chunk) |

## Judge against the full extractor

| Measure | Value |
| --- | --- |
| Chunks compared (both produced a kind) | 299 |
| Same kind | 296 (99.0%) |
| Disagreements | 3, all with the full extractor saying other: s10:1 and s20:4 (judge personal-note), s49:4 (judge personal-note) |
| Full extractor accuracy against the answer key | 297 of 300 (0.99), no failures |
| Edges proposed by the full extractor | 91 |
| Full extractor cost, 300 calls | US$ 0.0254 (US$ 0.000085 per chunk) |

The 3 disagreements all sit between personal-note and other, the two kinds the corpus makes hardest to tell apart.

## Regex baseline

The rules baseline runs without a model, on the same 300 chunks, against the answer key.

| Outcome | Chunks |
| --- | --- |
| Correct, kept | 163 |
| Correct, excluded | 56 |
| Wrongly excluded | 24 |
| Wrongly let through | 57 |

Injection detection: 20 chunks flagged, 14 of the 30 manipulation attempts flagged (16 missed).

## Sample stage

The design samples three chunks per source (first, middle, last) and keeps the full stage only for sources that show a visible kind in the sample.

On this corpus the rule skipped 22 of 60 sources. Of those, 15 contained at least one non-ignored chunk that the sample missed. These numbers describe what the rule does on the trap sources built into the corpus. They are not a rate, and the real rate depends on the real archive.

## Cost comparison (measured)

| Design | Judge calls | Full-extractor chunks | Cost |
| --- | --- | --- | --- |
| A: sample of 3, full only when visible | 180 | about 190 (38 visible sources) | about US$ 0.022 |
| B: judge on every chunk, full only on visible chunks | 300 | 187 (judge non-ignored plus the failure) | about US$ 0.026 |

B costs about US$ 0.004 more than A on this corpus and never skips a source that holds a non-ignored chunk. The design should therefore judge every chunk, not only a sample. The cost figures are computed from the measured per-call costs and the chunk counts above.

## Caveats

- The corpus is synthetic and easy. The labelers agreed on 99.3%, so the accuracy here overestimates the real case.
- The trap sources were built to break the sample rule. The 15 sources it lost are a property of the corpus design, not a rate.
- One run per model, with no repeat, so latency and cost are single observations.
- The real sample (A) is the next step. It will be drawn from a real archive through the owner's session, and it stays outside the repository.
