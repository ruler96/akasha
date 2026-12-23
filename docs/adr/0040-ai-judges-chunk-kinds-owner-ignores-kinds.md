# 0040. The model judges the kind of each chunk, and the owner chooses which kinds get no edges

- Status: Accepted (owner decision 2026-12-23)
- Date: 2026-12-23
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Amends: [ADR 0039](0039-owner-chosen-edge-extraction-ceiling.md), decision 1, which kept code-shaped, template, technical-spec and injection-flagged text out of edges; and the eligibility rule of the [server edge extraction spec](../features/server-edge-extraction/spec.md).

## Context

Server edge extraction reads each source in windows and proposes links between people, companies and places. Before any window is read, `isEligibleForEdges` decides for the whole source with literal rules: at least 30% code lines, a single `{{` template placeholder, a `"$schema"` or `openapi:` marker, and the injection phrases. The rules judge the whole text, so one pasted snippet can hide a conversation, and a conversation that quotes a template can be dropped. The rules match words, not the kind of text, and a manipulated source can avoid them.

The owner asked for the model to judge the kind of each piece of text, keep that judgment, and let the owner decide which kinds are ignored: "a IA classifica o tipo de cada trecho; eu escolho quais tipos ignorar, e nada some para sempre".

## Decision

1. The extraction runs per chunk, the windows the server already cuts (`textWindowsOf`). One model call per chunk returns the chunk's kind and its edges. The kinds are the `ChunkKind` enum: `conversation`, `personal-note`, `legal`, `financial`, `code`, `template`, `technical-spec`, `agent-prompt`, `manipulation-attempt`, `other`, and `unjudged`. `unjudged` marks the edges written before this decision; the migration sets it explicitly, and nothing is left null.
2. The judgment is stored per chunk: source id, window index, the window's sha256, the kind, the injection signal, the model, the prompt version and the time of the judgment. It is unique per source, window index, window hash and prompt version, so a chunk is never judged or charged twice for the same prompt version.
3. Every edge keeps the chunks it came from, one origin per row in an `edge_origins` table (source id and window index). An edge is hidden only when every origin is ignored. The judgment key includes the stage (`sample` or `full`); the winning judgment of a chunk is the full one when it exists, otherwise the sample one.
4. The literal injection rule stays, per chunk, as a second signal (`injectionSignal`). The model's judgment can be manipulated, so the effective kinds of a flagged chunk include `manipulation-attempt`, whatever kind the model gave it. The chunk is still read, and its proposals still wait for the owner.
5. The owner has a policy, `ignoredChunkKinds`, read through the `OwnerIgnoredChunkKinds` port like the edge ceiling. The default is written explicitly on every owner row and set by migration on existing rows: `code`, `template`, `technical-spec`, which is today's behaviour. Ignoring a kind hides its edges from the graph reads and from the proposals. Un-ignoring brings them back with no new reading and no new cost. Nothing is deleted.
6. One judge reads every chunk, and the full extraction runs only on the chunks that are visible, through the same spend ledger, recorded by stage:
   - a. Every chunk is judged by the cheap kind judge (kind only, no edges). A chunk is visible when its effective kinds are not all ignored.
   - b. Full extraction (kind and edges) runs only on the visible chunks that have no full judgment yet. A source whose chunks are all ignored is `judged-skipped`, and no full extraction runs.
   - c. When the owner un-ignores a kind, the chunks that became visible get a full extraction, and the chunks already judged are not read again.
   - Benchmark (team, 2026-12): judging every chunk costs about US$0.001 more per 300 chunks than the three-sample stage, and loses no source. With the three-sample stage, 15 of the 22 sources that were skipped had a visible chunk. This is why the sample stage is dropped.
   When the owner changes the policy, the backlog re-queues the `judged-skipped` sources that are no longer all ignored.
7. Eligibility keeps two rules only: text that is empty, and the owner's edge ceiling (ADR 0039). The code, template, technical-spec and injection regexes leave eligibility; they become the model's judgment and the literal alarm of decision 4.
8. The spend cap is unchanged: `EDGE_DAILY_SPEND_LIMIT_USD`, US$2 per owner's local day, counts both stages by stage.
9. Judging the sources already read (about 1,000 at the time of this decision) is not part of this decision. It is a separate backfill that runs only after the owner approves a cost estimate.

## Options rejected

- **Keep the literal rules and add a model judgment on top.** The rules would still hide mixed sources and still be the first word on every source.
- **One judgment for the whole source.** A source mixes kinds: a personal note can quote a contract. The judgment has to be per chunk.
- **Extract everything and filter the edges afterwards.** It spends the full cost to produce edges the owner has chosen to hide.
- **Drop the injection rule because the model judges.** A manipulated model can be talked out of its own judgment; the literal alarm is the second signal, not a replacement.

## Consequences

- The model sees the text of every chunk it judges, through the same provider settings as ADR 0039 (`provider.data_collection: deny`). No new recipient of data.
- The judge is a second model call per source. It costs less than the full extraction because it reads three chunks and produces no edges, not because of the model; the judge uses the extraction model. Prices on 2026-12-23 (OpenRouter, US$ per million tokens in/out): `qwen/qwen4-35b-a3b` 0.02 / 0.15, `qwen/qwen3.8-flash` 0.15 / 0.47, so the cheaper alternative was 7 times more expensive. It is the price of skipping the full extraction for ignored sources.
- A source judged skipped keeps its judgment. When the owner un-ignores a kind, the source is re-queued and its judgment is reused; no new reading is paid for a chunk already judged under the same prompt version.
- A prompt version change re-judges every chunk once under the new version. The unique key makes this explicit rather than silent.

## Reopen when

- The owner asks for a policy per box, or per source.
- The judgment is used to decide anything beyond whether edges are shown (for example, whether a chunk is read at all).
- A provider other than OpenRouter judges chunks.
