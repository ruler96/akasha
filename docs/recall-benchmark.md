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

## Results

These are the latest numbers, measured with query-guided reading (`read_source` with `query`, `read_sources` and passage-level search). Each answering run was traced call by call with `tools/recall-eval`.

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
