# Recall benchmark

This page answers one question: once a person's real archive is migrated into akasha, does an AI answer questions about that person's life as well as an AI reading the raw files? Only aggregate numbers are published. The questions, the answers and the archive are private.

## Setup

- **Data:** one owner's two working repositories. They hold notes, therapy and coaching sessions, contracts, finances, content drafts and media.
- **Migration:** done with the product's own tools: the `akasha import --plan … --boxes …` CLI, `accept_facts`, and Jev verification for unrestricted boxes. It ran on a local instance with the production code and the default rate limits.
  - 926 plan items became 920 sources. The other 6 were byte-identical duplicates.
  - 0 manifest rows are missing.
  - The four videos over 100 MiB were uploaded multipart.
  - Restoring into a second owner gave identical records.
- **Questions:** 60 questions in pt-BR, 10 in each of 6 categories:
  - single facts;
  - people and relationships;
  - change over time;
  - synthesis across files;
  - open commitments;
  - absent or trap (the right answer is "not in memory").

  29 questions have a restricted box as their primary source. Every gold answer quotes the source literally.
- **Arms:** both arms used the same model (Claude Sonnet), the same prompt shape and 6 batches of 10 questions.
  - **Baseline:** an agent with `Read`, `Grep` and `Glob` over the two repositories.
  - **akasha:** an agent with only the akasha MCP tools, on an owner connection that sees every box. It was told to follow the server's memory protocol.
- **Judge:** a separate agent scored each question 0, 1 or 2 against the gold answer and its must-include points. It saw the two answers under shuffled labels and found out which arm was which only after scoring. It also flagged hallucinations, correct source citations and correct "not found" answers.

## Round 7: questions that cross people

This round asks 50 questions about people, all in pt-BR, over the same archive as round 6 (920 sources). The question kinds are: who belongs to whom, the path between two people, ties to organizations, how a relationship changed over time, and traps where the right answer is "not in memory". Each kind has 10 questions. 27 questions have a restricted box as their primary source.

- **Arms:** four, each answering every question. Raw files with `Read`, `Grep` and `Glob`. ai-memory 3.7.5 with the same texts. akasha before unified entities: `70aec4ae`. akasha now: current `main`, after the cutover to unified entities.
- **Brains:** both akasha builds ran on local instances restored from the round 6 state. The local brain holds about 160 relationship edges, against thousands in production.
- **Answers:** every arm answered fresh, in batches of 10, with Claude Sonnet and the same prompt shape. Each batch had all four arms.
- **Judge:** one blind judge, in batches of 10, scored each answer from 0 to 2 against the gold answer and its must-include points. The answers were shuffled per question, and the arm names were joined back only in aggregation. Aggregates were printed without the answers or names.

| Metric | Raw files + grep | ai-memory | akasha before | akasha now |
| --- | --- | --- | --- | --- |
| Score, 50 questions (max 100) | 86 | 88 | 89 | **92** |
| Hallucinations (50 answers) | 2 | **0** | **0** | **0** |
| Questions from restricted boxes (mean, max 2) | 1.63 | 1.67 | 1.70 | **1.78** |
| Tool calls per question | **2.78** | 4.78 | 2.88 | 3.24 |
| Path between two people (mean, max 2) | 1.30 | 1.90 | 1.70 | **2.00** |
| Ties to organizations (mean, max 2) | 1.80 | 1.80 | 1.80 | **1.90** |

Caveats:
- The judge varies by about ±2 points run to run. The gain from the cutover (89 to 92) is just above that, so it is a small improvement, not a proven one. ai-memory and the earlier akasha build sit within that variation.
- The brain is a worst case for akasha on relationship questions: about 160 edges here, against thousands in production.
- Each round 7 answer was judged once. The questions were written from the corpus and reviewed before the run; no independent person wrote them.

## Earlier: hybrid search, blind four-way

Round 6 is the first run with hybrid search. Its akasha arm calls `search` with a `question` and the terms it wants, so the vector leg embeds the question the agent actually asked. The arms are the raw files, ai-memory, the previous akasha build (`main`) and the hybrid build. The hybrid answers were produced fresh. The other arms' answers come from earlier fresh runs, so they are not re-run per round. One blind judge scored all answers together under shuffled labels, out of 200 over 100 questions.

| Metric | Raw files + grep | ai-memory | akasha, previous build | akasha, hybrid |
| --- | --- | --- | --- | --- |
| Score, 100 questions (max 200) | **177** | 166 | 165 | 176 |
| Hallucinations (100 answers) | 3 | **1** | 4 | **1** |
| Questions from restricted boxes (mean, max 2) | **1.74** | 1.60 | 1.57 | 1.72 |
| Tool calls per question | 4.5 | 4.3 | 3.7 | **3.4** |

The hybrid build is at parity with the raw archive, within the judge's ±2 points. It scores 11 more than the previous build and uses fewer calls per question. Every search call in the hybrid run passed `question` (198 of 198 calls).

### Retrieval gate

A deterministic check, no model, on the 80 questions that have gold sources. Recall is at source level, under the all-terms strategy the agent path uses first.

| Retrieval | recall@10 | recall@20 | MRR |
| --- | --- | --- | --- |
| Lexical only | 64.3 | 74.7 | 0.501 |
| Hybrid, source vectors, terms as query | 72.5 | 79.1 | 0.589 |
| Hybrid, chunk vectors, terms as query | 72.7 | 81.6 | 0.631 |
| Hybrid, chunk vectors, question embedded (shipped) | 75.2 | 85.2 | 0.654 |

The 90% recall@20 target was not met. The agent benchmark above is the decision measure.

How the hybrid search works:
- The vector leg scores each source by its best chunk. A source's full text is split into chunks of 1,800 characters with 200 overlap.
- Vectors are embedded with `@cf/baai/bge-m3` on Workers AI and stored in the owner's database, int8 quantized.
- Only the chunks the caller may see are scored. Scoring about 4,900 chunks of the local archive takes 8 ms at the median and 13 ms at the 95th percentile, measured inside the Worker. That is the scan alone, not search latency.
- Latency end to end, from the round 6 trace (local dev, remote Workers AI for the question embedding): search took a median of 306 ms and a p95 of 1,021 ms. ai-memory took 123 ms per call. The question embedding dominates.
- In-process search at owner size, measured outside the Worker: 18,800 chunks over 940 sources, both legs and fusion, in SQLite through `node:sqlite`, with a synthetic embedder, over 30 warm runs after one cold run. Cold 80.8 ms; warm p50 31.3 ms and p95 32.6 ms. The question embedding, the Worker and the Durable Object SQLite are not in this number, so it is not a production latency. The measurement was a temporary test and is not committed.
- Query embeddings are cached per owner in a bounded LRU keyed by the normalized question (case, accents and punctuation folded). In round 6, 11 of 198 search calls (5.6%) repeated an earlier normalized question, so the cache saves only a few embedding calls in this workload.
- The lexical and vector rankings are fused with reciprocal rank fusion.

Because the vector leg always returns up to the limit, a search can list sources whose text does not match the terms.

## Earlier results: query-guided reading

These are the numbers before hybrid search, measured with query-guided reading (`read_source` with `query`, `read_sources` and passage-level search). Each answering run was traced call by call with `tools/recall-eval`.

| Metric | Baseline (raw files) | akasha |
| --- | --- | --- |
| Score, 60 questions | 110 / 120 | **111 / 120** |
| Score, 20 held-out questions | 33 / 40 | 32 / 40 |
| Single facts (mean, max 2) | 1.9 | 2.0 |
| People and relationships | 1.8 | 1.9 |
| Change over time | 1.8 | 1.9 |
| Synthesis across files | 1.8 | 1.7 |
| Open commitments | 1.9 | 1.8 |
| Absent or trap | 1.8 | 1.8 |
| Questions from restricted boxes (mean) | 1.77 | 1.87 |
| Questions from other boxes (mean) | 1.90 | 1.83 |
| Hallucinations (all 80) | 5 | **0** |
| Correct source cited (all 80) | 77 / 80 | 73 / 80 |
| Trap questions answered "not in memory" | 13 / 13 | 13 / 13 |

The 20 held-out questions were written after the first rounds. Nothing was tuned on them.

## Against ai-memory

[ai-memory](https://github.com/akitaonrails/ai-memory) v3.7.5 joined as a third arm, on the same 80 questions:
- **Corpus:** the same 926 plan items, full text plus the same structured fields. That made 4,354 parts of about 300 words. Its embedding model, `multilingual-e5-small`, only reads about 512 tokens, as its docs note.
- **Access:** the agent used its hybrid search (`memory_query`) and page reads, the path its README recommends for agents. Calls went through a wrapper that traces them, like the akasha arm's proxy.
- **Defaults:** its secret redaction stayed on, as shipped. It touched none of the gold sources.
- **Judging:** ai-memory answered fresh. The akasha and baseline answers are the ones from the run above. One blind judge scored all three per question, with labels rotated per question.

| Metric | Baseline (raw files) | ai-memory | akasha |
| --- | --- | --- | --- |
| Score, 60 questions | 107 / 120 | 102 / 120 | **109 / 120** |
| Score, 20 held-out questions | **34 / 40** | 33 / 40 | 31 / 40 |
| Single facts (mean, max 2) | 1.9 | **2.0** | 1.9 |
| People and relationships | 1.8 | 1.6 | **1.9** |
| Change over time | **1.7** | 1.5 | **1.7** |
| Synthesis across files | **1.7** | 1.5 | **1.7** |
| Open commitments | **1.9** | 1.8 | 1.8 |
| Absent or trap | 1.7 | 1.8 | **1.9** |
| Questions from restricted boxes (mean) | 1.74 | 1.61 | **1.87** |
| Questions from other boxes (mean) | **1.83** | 1.79 | 1.76 |
| Hallucinations (all 80) | 4 | 3 | **2** |
| Correct source cited (all 80) | **78** | 71 | 70 |
| Calls per question | — | 5.1 | 5.3 |

The same akasha and baseline answers scored 111 and 110 with the previous judge, and 109 and 107 here. That is the judge's run-to-run variation of about ±2.

ai-memory is strongest on single facts and weakest where an answer spans people, dates or several files. Its parts are cut to fit the embedding window, so a long document arrives in pieces the agent has to put back together.

## How we got there

Every change below was measured on the same 60 questions, and the last three on the 20 held-out questions as well.

| akasha version | 60 questions | Held-out | What changed |
| --- | --- | --- | --- |
| First migration | 106 | — | Search plus `read_source` |
| Compact search | 100 | 30 | One-line hits, up to 150 lines. Rejected |
| Context windows | 98 | 31 | ~400 characters around each hit. Rejected |
| Same as the first, traced | 106 | 31 | The baseline for telemetry |
| **Query-guided reading** | **111** | **32** | Shipped |

The two rejected changes reshaped search output, and both lowered the score. Telemetry then showed why: search was rarely the problem.
- **Telemetry:** `recall-eval classify` joins every traced call with the gold sources. Of 21 failed answers, 17 failed on reading: the right source came back from search, usually first or second, and the answer still missed it.
  - 9 needed two to five sources, and the agent opened only one or two of them.
  - 5 answered from the search snippet without opening the source.
  - In 4 cases, the detail sat past the first 20,000-character page of a long source.
  - 3 failed in the index: the terms were in the source but on different lines.
- **Search-only check:** a deterministic check with no model ran over all 80 questions. It found that the index never failed to match a term that was present in the text.
- **The fix:** read by question, not by page. `read_source` with `query` returns the matching passages of the whole source. `read_sources` does the same for up to six sources in one call. Search also accepts all terms within one passage, not only within one line.
- **After the fix:**
  - Failed answers went from 21 to 17.
  - Index failures went from 3 to 0, and reading failures from 17 to 14.
  - Calls per question went from 5.5 to 5.3.
- **What still fails:** in most of the remaining reading failures the agent skipped the reading step the protocol asks for. It answered from the snippet, or opened only part of the sources.

## Reading the results

- **akasha now matches or beats the full raw archive.** It scored 111 against 110 on the 60 questions and 32 against 33 on the held-out set. This is within the judge's run-to-run variation of about ±2 points, so the honest reading is parity.
- **No hallucinations.** akasha invented nothing in 80 answers, against 5 for the baseline, and both arms got every trap question right.
- **The baseline only works on one laptop.** It needs the full archive on local disk, with no boxes, no roles and no restricted areas. akasha gives the same answers from any MCP client. A limited connection sees only its boxes, and restricted boxes need a passkey.

## Caveats

- There was one owner, one archive and one run per configuration, and the baseline answers were reused across rounds. The questions were written by an agent from the archive and checked against it. No independent person wrote them.
- The judge is a model. It was blind to the arm, though in a few batches source labels hinted at it. It was not checked against human scores, and re-judging the same answers moved totals by up to 2 points.
- Seconds per question are not reported. Self-reported agent timings proved unreliable.
- The akasha arm ran on a local instance (`wrangler dev`), not in production. Latency in production adds the network round trip.
- The in-process search figure above is not measured in the Worker or on Durable Object SQLite, so production search latency is still unmeasured.
- Round 6 scores 100 questions with one judge run. The other arms' answers are from earlier fresh runs, not re-run for this round.
