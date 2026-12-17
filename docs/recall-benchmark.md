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

| Metric | Baseline (raw files) | akasha |
| --- | --- | --- |
| Total score | 108 / 120 (90.0%) | 106 / 120 (88.3%) |
| Single facts (mean, max 2) | 2.0 | 2.0 |
| People and relationships | 1.8 | 1.7 |
| Change over time | 1.6 | 1.6 |
| Synthesis across files | 1.8 | 1.7 |
| Open commitments | 1.9 | 1.8 |
| Absent or trap | 1.7 | 1.8 |
| Questions from restricted boxes (mean) | 1.81 | 1.74 |
| Questions from other boxes (mean) | 1.79 | 1.79 |
| Hallucinations | 1 | 0 |
| Correct source cited | 58 / 60 | 51 / 60 |
| Trap questions answered "not in memory" | 10 / 10 | 10 / 10 |
| Tool calls per question (mean) | 4.67 | 4.82 |
| Seconds per question (mean) | 52.8 | 82.9 |

- **Head to head:** akasha scored higher on 5 questions, the baseline on 6, and the rest tied.
- **Server side:** 383 akasha tool calls, mostly `search` and `read_source`. Median server latency was 8 ms and median response size 5.6 KB.
- **akasha misses:** 13 questions scored below 2:
  - 8: the search never surfaced the right passage;
  - 4: temporal reasoning, such as which version is current or ordering events;
  - 1: other.
- **Pilot:** an earlier 12-question run, before `read_source` existed, scored 23/24 for the baseline and 22/24 for akasha.

## Reading the results

- **Parity on quality.** akasha matches an agent that has the whole raw archive and `grep`. Every fact went through classification, box placement and a lossless round trip, and none was lost on the way.
- **Fewer inventions.** akasha had no hallucinations, against one for the baseline. Both arms got every trap question right.
- **akasha is slower.** It takes about 30 s more per question. The agent searches first and then reads whole sources page by page. `grep` over local files is a hard baseline to beat on speed.
- **Citations are weaker.** akasha cited the right source less often (51 against 58), because it cites source titles rather than paths. Grouped search results are new, and agents do not yet always carry the source id into their answer.
- **The baseline only works on one laptop.** It needs the full archive on local disk, with no boxes, no roles and no restricted areas. akasha gives the same answers from any MCP client. A limited connection sees only its boxes, and restricted boxes need a passkey.

## Next steps

- **Better retrieval:** this covers 8 of the 13 misses. Options are term expansion for pt-BR inflections, ranking that also weighs the source title and box, and a `search` mode that returns the top passages of the best sources in one call.
- **Temporal reasoning:** this covers 4 of the 13 misses. Options are to surface the `valid_from` and `superseded_by` of facts in `search` and `read_source`, and to have the memory protocol ask for "latest version first".

## Follow-up

The branch `feat/grep-like-recall` acts on both findings: `search` gains a `compact` format that shows the passages around each match, several `queries` per call, an `order` by the date of the source, superseded marks and a protocol that answers from the passages and opens a source only when it needs the whole text. It also trims the `tools/list` and `status` payloads. Run the benchmark again to measure the effect on score and time.

## Caveats

- There was one owner, one archive and one run per arm. The questions were written by an agent from the archive and checked against it. No independent person wrote them.
- The judge is a model. It was blind to the arm, but it was not checked against human scores.
- The akasha arm ran on a local instance (`wrangler dev`), not in production. Latency in production adds the network round trip.
