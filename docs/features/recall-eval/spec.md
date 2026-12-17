# Recall eval

**Status:** Building
**Tier:** 🟢
**Owner approval:** approved 2026-12-17
**ADRs:** none
**Not changing:** the server, the MCP tools and the benchmark packages; the CLI only exports `protocolBodyOf`

## Problem

Blind benchmark rounds blame `retrieval_missed` for four different failures: the agent's terms are not in the gold text (QUERY), the terms are in the gold text but the search did not match (INDEX), the gold source came back below the cut-off (RANK), or it was shown and still missed (READING). Without the split there is no way to know what to fix.

## Goals

- `gold`: map the `sources` of a question set to source ids through the `externalReference` of an export's records.
- `search`: no model; run deterministic query strategies per question against the search tool and report recall@1/5/10/20 and MRR per strategy, per category, restricted or not, plus an index check of every question term against the gold text.
- `trace-proxy`: a loopback proxy that holds the owner session, rotates the refresh token in a private file and logs every call with its labels, args, returned source ids, bytes and server time.
- `classify`: join a trace, the gold and the scores and name the failure of each failed question, with wall time and call counts.

## Non-goals

- Calling any model or paid API.
- Running against a remote server; the owner points `AKASHA_URL` where they want.
- Printing or storing memory content: reports hold counts, ids and paths; queries appear in `classify` output only with `--include-queries`.

## Design

### Data flow

`gold` reads `records.jsonl` and writes `gold.jsonl` (`id`, `goldSourceIds`, `unmapped`). `search` reads questions and gold, calls `search` and `read_source` through the shared gateway (CLI protocol client, rate-limit retry, token source) and writes `eval.json` and `eval.md`. `trace-proxy` appends one JSON line per call. `classify` reads trace, gold, scores and `records.jsonl` (for the gold texts) and writes one line per failed question.

### Interfaces

Strategies are `{ name, queriesOf }` objects in `strategies.ts`; a new strategy is one more entry. The proxy keeps the old interface: `POST /` with `{"tool","args"}` and `GET /tools`, labels in `x-agent` and `x-question`.

### Failure handling

Bad JSON answers 400 and the proxy keeps serving; an upstream failure answers 502 and is logged. A gold source with no text or a failed question with no gold entry stops `classify` with a message.

## Open questions → answers

| Question | Options | Owner's answer | Date |
| -------- | ------- | -------------- | ---- |
| Is the answer to INDEX versus QUERY decidable offline? | gold texts from the export | a query whose every word occurs in a gold text and still missed it is INDEX | 2026-12-17 |

## Test strategy summary

Vitest on synthetic fixtures with a fake MCP server: mapping, strategies, metrics, result parsing, token rotation, the search evaluation with a deliberately blind index, the proxy over a real loopback socket, every failure cause.
