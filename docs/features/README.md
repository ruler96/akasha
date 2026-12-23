# Features

One folder per feature or fix: `docs/features/<slug>/`. Slugs are kebab-case, without dates.

## Required files

`spec.md`, `plan.md` and `test-plan.md` are required together. Never one without the others. `tester-briefing.md` is written by the developer when the build ends.

## Start a new one

Use the `feature` skill, or copy [`_template/`](_template/) to `docs/features/<slug>/` by hand.

## Rules

- A fix gets the same folder. Its spec may be ten lines; it still exists.
- Folders stay after shipping. They are the history of why the code is the way it is.
- The header of `spec.md` carries the status line: `**Status:** Draft | In review | Approved | Building | Shipped YYYY-MM-DD`. The folder's row below carries the same status, plus the PR link once shipped; write `Shipped` on the branch right before the merge, never in a follow-up ([HARNESS §7 → Status](../../.claude/HARNESS.md#7-ship)).
- Order of approval: spec approved by the owner, then plan, then test plan, then code.
- Process details: [`.claude/HARNESS.md`](../../.claude/HARNESS.md).

## Index

One row per folder, in the order the features ship; a row that turns `Shipped <date>` moves below the last row shipped on or before that date.

| Feature | Delivers | Status |
| ------- | -------- | ------ |
| [End-to-end flows](end-to-end-flows/spec.md) | `pnpm e2e`: the owner-facing flows in a real browser, passkey and CLI against a throwaway server | Shipped 2026-12-17 |
| [Scopes and relationships](scopes-and-relationships/spec.md) | Boxes and relationships inside one owner: `list_boxes`, `neighbors`, `path`, `relationship_timeline`, `identity_of`, relationship review and grants with a box set | Shipped 2026-12-17 |
| [Recall eval](recall-eval/spec.md) | `recall-eval`: gold mapping, model-free search recall, a tracing proxy and the failure classifier | Building |
| [CLI in bare containers](cli-docker-matrix/spec.md) | `pnpm --filter @akasha/cli test:docker`: the CLI in bare Linux, Alpine and Ubuntu containers against a fake server, and the fixes it found | In review |
| [Session handoff](session-handoff/spec.md) | `handoff`, `handoffs`, `resume_handoff`, `close_handoff`: a session's working state moves between AIs inside the box visibility | Building |
| [Search memory bounded](search-memory-bounded/spec.md) | The vector leg scans chunks in pages and degrades to the lexical sources, never a 500 | Building |
| [Search latency](search-latency/spec.md) | Int8 chunk cache under a byte budget, timings in the search result, and a per-owner search rate limit | Building |
| [CLI for a returning user](cli-returning-user/spec.md) | the CLI after a long gap: session refresh under concurrency, verify backoff, `--help`, basename-only report lines, awaiting-attachment count | Building |
| [Query-guided reading](query-guided-reading/spec.md) | `read_source` with a query, `read_sources` and passage-level search, from the reading failures of the traced run | Building |
| [Owner deletion](owner-deletion/spec.md) | `delete:owner`: an operator removes a suspended owner's brain, objects, containers, OAuth keys and directory rows, resumable and audited | In review |
| [Security review of program 3](security-review-program-3/spec.md) | Seven findings of the program 3 review: held extracted media in open boxes, injection flags on extracted text, container hardening, HTML entities, `renditionOf` checks and CLI error redaction | In review |
| [Docs freshness harness](docs-freshness-harness/spec.md) | `pnpm docs:check` and `pnpm docs:generate`, the `docs` gate, the CI check, the `docs-sweep` step in every PR and a dispatch-only weekly audit | In review |
| [Client harness](client-harness/spec.md) | Memory protocol, MCP prompts and resources, `brief` and `status` tools, and the Claude Code plugin with a `SessionStart` hook; the recall hook, the stop capture and invited-people onboarding are not built | Building |
| [Source reading](source-reading/spec.md) | `read_source`, search grouped by source with titles and a prefix fallback | Building |
| [Restricted intake and move](restricted-intake-and-move/spec.md) | Restricted boxes accept raised content and the owner moves sources between boxes | Building |
| [Media text extraction](media-extraction/spec.md) | Durable jobs that extract text from screenshots, scanned PDFs, video, audio and long text so every input is searchable | In review |
| [Vision failures](fix-vision-failures/spec.md) | Dense images read in overlapping bands when one answer is cut, provider internal errors retried with jitter, and `akasha extraction --retry-failed` | In review |
| [Export of a live brain](export-live-writes/spec.md) | `akasha export` and `export_records` stay consistent while the brain is written to, page in 1000 records and resume after a failed page | In review |
| [Hybrid enrichment](hybrid-enrichment/spec.md) | Imports wait in the enrichment queue, reads hint the client AI to classify what they read, `brief` falls back to sources, and the owner's `all` needs a passkey and says every box | Building |
| [CLI progress every 5 seconds](cli-progress/spec.md) | Every long CLI command writes a progress line to stderr at least every 5 seconds; export stops at the first page with an excess record | In review |
| [Server-side entity linking](server-edge-extraction/spec.md) | Edges proposed on the server by a hosted model behind a neutral port, reviewed by the owner, idempotent and spend-capped; the owner chooses the highest sensitivity it may reach (default `personal`, [ADR 0039](../adr/0039-owner-chosen-edge-extraction-ceiling.md)) | In review |
| [Provider answers validated](provider-answers-validated/spec.md) | Workers AI and media container answers are parsed with schemas at the adapter; a mismatch is the typed malformed failure | In review |
| [Adapter tests import their adapter](adapter-tests-import-adapter/spec.md) | An adapter is importable by its own `<name>-adapter.test.ts` and by any contract test; other imports stay flagged; stale ratchet entries removed | In review |
| [Per-user language and timezone](user-locale/spec.md) | Each user's language and timezone, captured from the browser at invite acceptance, followed by prompts, day math, caps and output | Approved (plan), code pending |
| [Benchmark fetcher injected](benchmark-fetcher-injected/spec.md) | The benchmark takes its fetcher from the entry point instead of defaulting to global fetch | In review |
| [Command line reads the owner's language](user-locale-cli-output/spec.md) | `whoami` shows the owner's stored language and time zone; a missing value falls back to en-US and UTC | In review |
| [Command line report lines follow the owner's language](user-locale-cli-report-lines/spec.md) | Import, extraction, verify, move, restore, watch and whoami report lines are catalogue text in en-US and pt-BR; a missing locale is named, never silent | In review |
| [Random bytes port](random-bytes-port/spec.md) | The Random port gives bytes; the system implementation is a server adapter with a contract test; random reaches the handlers through the bundle and serveRequest | In review |
| [Text-ceiling split test is deterministic](media-text-split-deterministic/spec.md) | The PDF text split test uses an injected small ceiling instead of 30 MB of text, so it cannot time out under load | In review |
| [The system pause rejects when aborted](pause-abort/spec.md) | An aborted pause rejects with the abort reason instead of waiting forever | In review |
| [CLI fake session log contract](cli-fake-session-log-contract/spec.md) | The CLI fake session log persists lines like the real log, so tail assertions match production | In review |
| [Output text and page language (L7, part 1)](user-locale-output-text/spec.md) | The catalogue keyed by output text, the Accept-Language locale on the sign-in page, and the recorded English fallback | In review |
| [Core storage port](core-storage-port/spec.md) | `libs/core` holds no storage engine: the SQL moves behind a storage port in `libs/store-sqlite`, and the tables, tool surface and owner data stay as they are | Draft |
| [Features index merges by union and is checked](features-index/spec.md) | `docs/features/README.md` merges by union, and `pnpm docs:check` fails on a feature folder with no row, two rows, or a row whose folder is missing | In review |
| [Edge extraction judges the kind of each chunk](edge-chunk-judgment/spec.md) | The model judges the kind of each chunk and the owner chooses which kinds get no edges, nothing deleted and no cost paid twice; PR 0 is the spec, the ADR and the core types | In review |
| [Unified entities: one person across boxes](unified-entities/spec.md) | One person per owner in the graph, facts and edges stay in their box, and every read shows only the boxes the connection can see; design only, the migration and reads follow in six PRs | Proposed |
