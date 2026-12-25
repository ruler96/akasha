# Architecture Decision Records

An ADR records one architecturally significant decision: the context that forced it, the option chosen, the options rejected and why, and the conditions under which it should be reopened. ADRs are short, immutable once accepted, and written from [`_template.md`](_template.md).

## Numbering

- File name: `NNNN-kebab-slug.md`, four digits, assigned in order of creation.
- Numbers are never reused and never renumbered.
- The index lists every record in number order, with the title, status and date the record states.
- A decision is changed by writing a new ADR and marking the old one `Superseded by [NNNN](NNNN-slug.md)`. The old file stays in place.

## Status lifecycle

- `Proposed`: written, not yet confirmed by the owner or pending a spike.
- `Accepted`: confirmed; the code follows it.
- `Superseded by [NNNN](NNNN-slug.md)`: replaced; kept for history.

A `Proposed` ADR moves to `Accepted` by editing its status line and date. Any other change of substance requires a new ADR. A change to authentication, owner isolation or storage always needs one.

## Index

| Number                                                                         | Title                                                                                      | Status                    | Date       |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ | ------------------------- | ---------- |
| [0001](0001-harness-single-source-in-agents.md) | The harness has one source under .agents and a thin adapter per tool | Accepted | 2026-12-16 |
| [0002](0002-client-ais-classify-the-server-validates.md) | Client AIs classify, the server validates | Accepted | 2026-12-16 |
| [0003](0003-jev-flags-never-changes-data-the-floor-only-rises.md) | The Jev verifier only flags, and rules hold a raise-only sensitivity floor | Accepted | 2026-12-16 |
| [0004](0004-one-durable-object-sqlite-database-per-owner.md) | One Durable Object SQLite database per owner behind a D1 directory | Accepted; amended by [0007](0007-multi-tenancy-as-built-state-placement-and-owner-tools.md) | 2026-12-16 |
| [0005](0005-invite-only-sign-up-with-passkeys-and-no-email.md) | Invite-only sign-up with passkeys, no email and no passwords | Accepted; amended by [0007](0007-multi-tenancy-as-built-state-placement-and-owner-tools.md) | 2026-12-16 |
| [0006](0006-oauth-2-1-with-pkce-resource-binding-and-rotating-tokens.md) | OAuth 2.1 with PKCE S256, resource binding and rotating tokens | Accepted; amended by [0007](0007-multi-tenancy-as-built-state-placement-and-owner-tools.md) | 2026-12-16 |
| [0007](0007-multi-tenancy-as-built-state-placement-and-owner-tools.md) | Multi-tenancy as built: state placement, owner tools and what changed from 0004 to 0006 | Accepted; amended by [0008](0008-boxes-and-relationships-inside-one-owner.md) | 2026-12-16 |
| [0008](0008-boxes-and-relationships-inside-one-owner.md) | Boxes and relationships inside one owner, and append-only schema migrations | Accepted | 2026-12-17 |
| [0009](0009-per-connection-box-selection-and-passkey-approval-for-restricted-boxes.md) | Per-connection box selection, and a passkey to widen it to a restricted box | Accepted; the owner's `all` and the protocol text are amended by [ADR 0028](0028-hybrid-enrichment-imports-queue-and-reads-hint-the-client.md) | 2026-12-17 |
| [0010](0010-import-provenance-and-media-in-r2.md) | Import with provenance, and media in R2 | Accepted | 2026-12-17 |
| [0011](0011-hook-authentication.md) | Hook authentication: a loopback OAuth client with the refresh token in the macOS Keychain | Accepted | 2026-12-17 |
| [0012](0012-query-guided-reading-and-passage-level-search.md) | Query-guided reading and passage-level search | Accepted | 2026-12-17 |
| [0013](0013-jev-verification-reaches-every-box.md) | Jev verification reaches every box, and stored sources can be verified later | Accepted | 2026-12-17 |
| [0014](0014-restricted-boxes-never-reject-by-floor-and-sources-move-between-boxes.md) | Restricted boxes never reject by floor, and the owner moves sources between boxes | Accepted | 2026-12-17 |
| [0015](0015-media-text-extraction-as-durable-jobs.md) | Media text extraction as durable jobs behind a port | Accepted; open-box holding amended by [ADR 0020](0020-extracted-text-that-raises-an-open-box-is-held.md); amended by [ADR 0018](0018-server-prepares-media-in-a-container.md): video, oversized images and audio, HEIC/HEIF/TIFF and scanned PDFs are prepared by the server when it has the container binding | 2026-12-17 |
| [0016](0016-cli-renditions-are-made-locally-and-attached.md) | The CLI makes renditions locally and attaches them to the source | Accepted; amended by [ADR 0018](0018-server-prepares-media-in-a-container.md): the server prepares renditions when it can, and this CLI path is the fallback and `--prepare-locally` | 2026-12-17 |
| [0017](0017-cli-behaviour-in-bare-containers.md) | The CLI behaves the same in bare containers: no Keychain, no media tools, no locale | Accepted | 2026-12-18 |
| [0018](0018-server-prepares-media-in-a-container.md) | The server prepares media in a Cloudflare container; the CLI uploads originals | Accepted; hardened by [ADR 0021](0021-media-container-trusts-no-bytes.md) | 2026-12-18 |
| [0019](0019-source-vectors-in-the-owner-database-behind-an-embedder-port.md) | Source chunk vectors live in the owner's database behind an embedder port | Accepted | 2026-12-18 |
| [0020](0020-extracted-text-that-raises-an-open-box-is-held.md) | Extracted text that raises an open box is held until a box fits it | Accepted; amends [ADR 0015](0015-media-text-extraction-as-durable-jobs.md) for open boxes | 2026-12-18 |
| [0021](0021-media-container-trusts-no-bytes.md) | The media container trusts no bytes: type check by magic bytes, local-only tools, a restricted ImageMagick policy and a non-root user | Accepted; hardens [ADR 0018](0018-server-prepares-media-in-a-container.md) | 2026-12-18 |
| [0022](0022-docs-facts-are-checked-against-the-code.md) | Facts the docs state are checked against the code, and the sections they copy are generated | Accepted | 2026-12-18 |
| [0023](0023-owner-deletion-is-an-operator-action-on-a-suspended-owner.md) | Owner deletion is an operator action on a suspended owner: ordered, idempotent steps behind an operator token | Accepted | 2026-12-18 |
| [0024](0024-media-container-moves-to-the-durable-object-scheduling-policy.md) | The media container moves to the Durable Object scheduling policy in a replacement application | Accepted; amends [ADR 0018](0018-server-prepares-media-in-a-container.md) | 2026-12-18 |
| [0025](0025-export-reads-the-brain-as-of-its-first-page.md) | The export reads the brain as of its first page, in pages of 1000 records, with a resumable partial file | Accepted | 2026-12-18 |
| [0026](0026-dense-images-are-read-in-overlapping-bands.md) | Dense images are read in overlapping bands when one answer is cut | Accepted; amends [ADR 0015](0015-media-text-extraction-as-durable-jobs.md) | 2026-12-18 |
| [0027](0027-transient-provider-errors-retry-with-jitter-and-the-owner-can-rerun-failures.md) | Transient provider errors retry with jitter, keep their provider code, and the owner can re-run failed jobs | Accepted; amends [ADR 0015](0015-media-text-extraction-as-durable-jobs.md) | 2026-12-18 |
| [0028](0028-hybrid-enrichment-imports-queue-and-reads-hint-the-client.md) | Hybrid enrichment: imports wait in the queue, reads hint the client AI to classify what it reads, and an owner connection reaches every box after a passkey | Accepted; amends [ADR 0009](0009-per-connection-box-selection-and-passkey-approval-for-restricted-boxes.md) | 2026-12-18 |
| [0029](0029-the-text-layer-of-a-large-pdf-is-read-in-the-container.md) | The text layer of a PDF over the document limit is read in the container and split like any long text | Accepted; amends [ADR 0015](0015-media-text-extraction-as-durable-jobs.md) | 2026-12-21 |
| [0030](0030-dependency-rule-and-composition-root.md) | Dependency rule: libs/core holds no I/O, adapters sit at the edge, and each runtime composes its own dependencies | Accepted | 2026-12-21 |
| [0031](0031-provider-failures-are-outcomes-with-one-disposition-table.md) | Provider failures are typed outcomes with a disposition per consumer, and every provider call has a time and size bound | Accepted | 2026-12-21 |
| [0032](0032-jev-spend-is-capped-per-owner-per-utc-day.md) | Jev spend is capped per owner per UTC day in an append-only ledger | Accepted | 2026-12-21 |
| [0033](0033-session-handoffs-are-box-scoped-rows-in-the-owner-object.md) | Session handoffs are box-scoped rows in the owner's object, read through the same visibility as sources | Accepted | 2026-12-21 |
| [0034](0034-the-chrome-extension-is-removed.md) | The Chrome extension is removed; the MCP route refuses every extension origin | Accepted | 2026-12-22 |
| [0035](0035-no-third-party-in-the-core.md) | No third party in the core: processors are registered, reached through ports, and checked by the gate | Accepted; amends [ADR 0030](0030-dependency-rule-and-composition-root.md) | 2026-12-22 |
| [0036](0036-core-holds-no-storage-engine.md) | libs/core holds no storage engine: ports in core, SQLite in libs/store-sqlite | Proposed | 2026-12-22 |
| [0037](0037-server-entity-linking-amends-0028.md) | Server-side entity linking proposes edges with a hosted model behind a neutral port; amends ADR 0028's rejected server extraction | Accepted (feature direction); spec pending | 2026-12-22 |
| [0038](0038-user-locale-and-timezone.md) | Each user has a language and a timezone captured from the browser; instants stay UTC and day math uses the user's zone | Proposed | 2026-12-22 |
| [0039](0039-owner-chosen-edge-extraction-ceiling.md) | The owner chooses how sensitive a source may be and still get edges, default personal, sent to OpenRouter with data collection denied | Accepted | 2026-12-23 |
| [0040](0040-ai-judges-chunk-kinds-owner-ignores-kinds.md) | The model judges the kind of each chunk and the owner chooses which kinds get no edges; the literal code and template rules leave eligibility | Accepted | 2026-12-23 |
| [0041](0041-one-person-across-boxes.md) | One person per owner in the graph, with names, facts and edges kept in their box; identity links become merges and reads show only what the connection sees | Accepted | 2026-12-23 |
| [0042](0042-relationships-accepted-automatically-per-owner.md) | Relationships can be accepted automatically per owner, marked as not reviewed by the owner, and backfilled; facts keep owner review | Accepted | 2026-12-23 |
| [0043](0043-database-access-only-in-adapters.md) | Database access happens only in an adapter: the `database-access` gate counts database references and SQL literals outside adapters, and no app is exempt | Accepted | 2026-12-25 |
