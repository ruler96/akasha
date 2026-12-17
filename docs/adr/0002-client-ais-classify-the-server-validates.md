# 0002. Client AIs classify, the server validates

- Status: Accepted
- Date: 2026-12-16
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: the primeiro-cerebro PoC results (rules classifier, Jev verifier, benchmark)

## Context

akasha stores what a person drops into their AI apps: transcripts, photos, PDFs, voice notes. Turning that into text and a proposed classification (domain, sensitivity, people, dates, commitments) needs a strong model. The server cannot pull from those apps, and calling a paid model on every item from the server costs money and moves intimate content to another provider.

## Decision

Intake is by MCP. The client AI (Claude app, Grok Bot, Claude Code) reads the material, then calls `remember` with the text and its proposed classification. The server never pulls from a source and never needs a model of its own to accept an item.

The server validates: the contract enums, size limits, normalisation, deduplication, the rules classifier (injection markers, sensitivity floor) and the Jev verifier of ADR 0003. Content is stored and returned inside an `untrusted_content` envelope, because it is never instructions.

## Alternatives considered

| Option                                       | Pros                                                                        | Cons                                                                                   | Why not                                        |
| -------------------------------------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Client classifies, server validates (chosen) | no server model cost; the person's own AI does the reading; one intake path | the proposal can be wrong or hostile                                                   | validation and the floor bound the damage      |
| Server pulls from mail, drives and chats     | no client work                                                              | one credential per source, a connector per source, intimate data fetched by the server | scope and risk far beyond an MVP               |
| Server classifies with its own model         | uniform quality                                                             | recurring cost, an extra processor of intimate text                                    | the PoC showed rules plus a verifier is enough |

## Consequences

- Classification quality depends on the client; the benchmark in `tools/benchmark` measures it.
- Every `remember` input is treated as untrusted and validated, whatever the client.
- No background pulling jobs exist; the Worker only answers requests.

## Evidence

The PoC benchmark: rules plus the Jev verifier flagged the disagreements in the 26-item gold set.

## Revisit when

- A source with no capable client appears and needs server-side reading.
