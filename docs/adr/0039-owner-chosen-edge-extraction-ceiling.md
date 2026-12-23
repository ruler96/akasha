# 0039. The owner chooses how sensitive a source may be and still get edges

- Status: Accepted (owner decision 2026-12-23)
- Date: 2026-12-23
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Amends: [ADR 0028](0028-hybrid-enrichment-imports-queue-and-reads-hint-the-client.md) and the eligibility rule of the [server edge extraction spec](../features/server-edge-extraction/spec.md), which kept intimate and secret boxes out of server extraction.

## Context

Server edge extraction sends a source's text to a hosted model through OpenRouter to propose links between people, companies and places. The first version refused every source above `personal`, in code, for every owner. The akasha is multi-tenant and public, so a change that applies to all owners by default is not acceptable.

The owner asked for links from intimate and secret material too: "pode ir tudo até secreto e íntimo, quero ligações".

## Decision

1. The owner has one ceiling for edge extraction: the highest sensitivity of a source that may get edges. The values are the `Sensitivity` levels in their existing order (`public`, `personal`, `intimate`, `secret`). A source above the ceiling gets no edges. Text that is empty, code-shaped, a template or a technical spec, or flagged for injection still gets none, whatever the ceiling.
2. The default is `personal`, which is today's behaviour. Migration `0005_owner_edge_ceiling.sql` adds the column to `owners` and sets `personal` on every existing row in the same step. A new owner is created with `personal` written explicitly. Nothing reads a missing value as a default: a missing ceiling in the owner's storage is an error.
3. The ceiling is stored on the directory record (`owners.edge_ceiling`), cached in the owner's Durable Object storage with each MCP request (as the locale is), and read through the `OwnerEdgeCeiling` port by source intake, the backlog and the edge extraction runner.
4. The owner sets it with the owner-only tool `set_edge_extraction_ceiling`. `status` and `extraction_status` show the current ceiling.
5. Lowering the ceiling stops new extraction for the sources above it. It does not delete edges already written. Raising it queues the sources that were skipped only when the owner runs `edge_extraction_backlog`.
6. Data goes to OpenRouter. The request asks OpenRouter to route only to providers that do not collect data (`provider.data_collection: deny`, with `require_parameters: true`), as the adapter already does for every source. Raising the ceiling sends intimate and secret text to that provider, so the owner accepts that choice when they raise it.
7. The spend cap is unchanged: `EDGE_DAILY_SPEND_LIMIT_USD` (US$2 per owner's local day) applies to whatever is extracted, whatever the ceiling.
8. Owner-facing text goes through the output catalogue. Tool descriptions stay English, because models read them.

## Options rejected

- **A global change to the constant.** It would send intimate and secret text of every owner to OpenRouter, including owners who never asked.
- **A per-box flag.** The owner's request is about how sensitive the material is, which is the sensitivity the system already assigns to each source. A second flag would have to agree with it.
- **Extraction on the client path only.** The client path already exists (`pending_enrichment`, `submit_enrichment`), but it needs an AI session open. The owner wants the links without one.

## Consequences

- An owner who raises the ceiling to `secret` sends intimate and secret material to OpenRouter under the provider settings above. The status and the tool show the choice.
- The core rule is a single comparison against `SENSITIVITY_ORDER`. It is covered for every pair of sensitivity and ceiling.
- Existing owners are unaffected until they raise the ceiling.

## Reopen when

- OpenRouter's data policy or the `data_collection` setting changes.
- A provider other than OpenRouter is used for edges.
- The owner asks for a ceiling per box.
