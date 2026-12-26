# akasha — agent guide

Read by Claude Code (`CLAUDE.md`), Codex (`AGENTS.md`) and Gemini (`GEMINI.md`): the three names are the same file.

**Process lives in `.claude/HARNESS.md`. Read it before any feature, fix or review.**
Decisions live in `docs/adr/`. Traps live in `docs/learnings/`.

## What this is

akasha is an open-source, invite-only, multi-tenant "first brain": a private memory that a person and their AI agents share. Client AIs read what the person drops in and call the `remember` MCP tool; the server validates, applies a sensitivity floor, and stores a graph of entities, facts, dates and commitments that role agents read through their own slice. It runs on Cloudflare Workers.

## Privacy is the top invariant

akasha stores intimate data. Isolation between owners comes before every feature and every deadline. A change to authentication, owner isolation or storage is 🔴: it needs an ADR, a security review and a human checklist. Memory content, tokens and secrets never appear in logs, errors, fixtures or prompts beyond what a question needs. Only the routing module turns an owner id into a Durable Object stub ([ADR 0004](docs/adr/0004-one-durable-object-sqlite-database-per-owner.md)); the sensitivity floor only ever rises ([ADR 0003](docs/adr/0003-jev-flags-never-changes-data-the-floor-only-rises.md)).

## Layout

```
apps/server         @akasha/server: the Worker with OAuth, passkeys, invites, the MCP tools and the Brain Durable Object
apps/media-container @akasha/media-container: the Cloudflare Container image (ffmpeg, poppler, ImageMagick, libheif) that the server binds to prepare media
libs/media-preparer  @akasha/media-preparer: the Node-only preparer that turns video, long audio, scanned PDFs, HEIC/TIFF and oversized images into renditions; used by the CLI and the media container
libs/file-system-adapters  @akasha/file-system-adapters: the Node FileSystem adapter (the file system port's node implementation), shared by the CLI and the e2e and recall tools
libs/loopback-listener-adapters  @akasha/loopback-listener-adapters: the Node loopback listener (the listener port's node implementation) that the CLI callback server and the recall trace proxy share
libs/software-authenticator  @akasha/software-authenticator: the software passkey authenticator for the local token and the test clients (the passkey authenticator port's node-free software implementation)
libs/free-port    @akasha/free-port: the free loopback ports the e2e runs use, picked at startup so two runs at once do not share one
libs/edge-extractor-openrouter  @akasha/edge-extractor-openrouter: the OpenRouter adapter behind the EdgeExtractor port for server-side edge extraction; one bounded call per window, strict JSON schema, validated with zod
libs/jev-client  @akasha/jev-client: the TypeSafe HTTP client for the Jev verifier; posts through an injected transport (url and fetch) and bounds the response
libs/processors  @akasha/processors: the registry of external processors (name, hosts, adapter files, what each receives), read by the architecture and docs gates; core must not import it
libs/client         @akasha/client: the shared HTTP and MCP client for the akasha command line and the recall evaluation: protocol calls, OAuth token refresh, rate-limit retry, request timeouts and the shared constants; uses an injected fetch and timers only in its adapter
libs/core           @akasha/core: contract enums, policy, rules classifier, sensitivity floor, injection rules, text normalisation, graph SQL, the verifier port; no I/O
libs/clock-adapters  @akasha/clock-adapters: the system clock (the clock port's system implementation, `systemClock`) that the server, the CLI and the e2e runs read
libs/store-sqlite   @akasha/store-sqlite: the SQLite implementation of core's storage ports (spend ledger, intake duplicates, handoffs, the harness counts and the read audit so far; the rest of the SQL moves here by aggregate); only the server composes it
plugins/claude-code  the Claude Code plugin: MCP connection, skills and a session-start hook, static files only
tools/benchmark     @akasha/benchmark: the classifier benchmark, its scorer, fixtures and committed results
tools/e2e           @akasha/e2e: the end-to-end flows against a throwaway local server with a virtual passkey, run by hand
tools/cli           @akasha/cli: the akasha command line (sign-in with a Keychain-held refresh token, setup of the Claude Code plugin, export of the whole brain to Markdown and raw records, import)
tools/recall-eval    @akasha/recall-eval: retrieval telemetry, with gold mapping, model-free search recall, a tracing proxy and the failure classifier
tools/docs-check     @akasha/docs-check: keeps the docs true to the code: generated sections, the decision record index, internal links and the facts the docs state
tools/architecture  @akasha/architecture: the architecture gate: import direction between packages, the forbidden APIs (fetch, timers, clock, randomness, env bindings) outside the adapters and the composition root, the network I/O (only in the files a registered processor declares), the outbound hosts (registered processors only), the third-party imports (composition roots only) and the runtime dependencies of the core packages (allow-listed), with a ratcheted allow-list ([ADR 0030](docs/adr/0030-dependency-rule-and-composition-root.md), [ADR 0035](docs/adr/0035-no-third-party-in-the-core.md))
docs/adr            architecture decision records
docs/learnings      dated traps, with what inspired them and when they were revisited
docs/features       one folder per feature: spec.md + plan.md + test-plan.md
docs/runbooks       step-by-step procedures followed by hand, each step with an expected result and an `If it fails` line
.agents/skills      skills (single source; `.claude/skills` links here)
.agents/roles       agent role bodies shared by `.claude/agents` and `.codex/agents`
.agents/hooks       hook scripts shared by `.claude/settings.json` and `.codex/hooks.json`
scripts             the local gate and its tests
```

Applications go under `apps/`, shared libraries under `libs/`, tooling under `tools/`; a feature that adds one adds its line here. Every workspace package has a `README.md` that states purpose only: no commands, configuration, file paths or symbols. Update it in the same change as the code it describes.

Nothing in `apps/server` or `libs/core` may import a Node-only module (`node:fs`, `import.meta.url` file paths): the Worker bundle would crash. Paths live only in `tools/`.

## Language

Everything in the repo is in English: code, identifiers, docs, ADRs, learnings, commits, PR titles and bodies. Conversation with the owner may be in Portuguese; files never are. The one exception is the Jev question sets, which keep a pt-BR variant beside the English one, selected by `JEV_LANGUAGE` (`en` | `pt-BR`).

## Code conventions

- No comments; names carry the meaning. The one exception is a pointer to a decision: one line, `// NB ADR NNNN: <the rule in one sentence>`, on the constant or function that embodies it. No acronyms in identifiers.
- Flat `if`s, early returns, no `else`. A compound condition gets a name (`isExpiredInvite`) before the `if` that uses it.
- Never `?? defaultValue` to mask a missing value. Model absence explicitly: throw, return early, type it `T | null`, or make the field required upstream.
- Enums over string literals. Constants over magic literals, in the module's `constants.ts`.
- Function declarations. Named parameters (one object) whenever a function takes more than one.
- Array methods over loops. Short files with one purpose. Type everything.
- No `.js` extensions in imports.
- Recurring mechanics have one shared helper. Search before adding a local copy; a new one goes under `libs/core` or the owning module.
- Read neighbouring code first and match it; the repo must read as if one engineer wrote it.
- Never print or commit secrets. `.env*` and `.dev.vars` are gitignored and agents never edit them; `.env.example` documents the variables.

## Commits and branches

- Branches: `feat/<slug>`, `fix/<slug>`, `docs/<slug>`, `chore/<slug>`.
- Commits: Conventional Commits, `type(scope): summary`, en-US. Never `git add -A`, `git add .` or `--no-verify`.
- Commit and push only when the owner asks. Never commit from `main`; branch first.
- Attribution lines required by the agent harness go at the end of the commit body.
- Never run `wrangler deploy`, `--remote` or anything else against Cloudflare; the lead deploys.
- Exception, owner-approved 2026-12-18: Workers AI calls only (embeddings, vision, speech) may reach Cloudflare from dev and tests, on the owner's personal account, with synthetic data or the owner's local copy and a US$1 total cap. Deploy and `--remote` for any other resource stay forbidden.

## Tests are mandatory

A change without tests is not done. Vitest for unit and request-level tests, red first, committed on their own before the implementation. No `sleep`; wait on a condition. A shell command that busy-waits (any `/dev/zero`, or a `while`/`until` loop without `--watch`, `gh run watch`, `wait`, `tail -f`, `inotifywait` or `fswatch`) is blocked by `guard-busy-wait.sh`; a `while read` loop whose input is a file redirect or a pipe ends with its input and is allowed; wait with `run_in_background` or a `--watch` command. Details in `.claude/HARNESS.md` → Prove. A red commit that the pre-commit hook refuses (the architecture suite is red by design) is never forced with `--no-verify`; its evidence is the failing test names and counts, written into the PR body's Test plan.

## Prompts

- Every model-facing text lives in a `*.prompt.ts` file inside the `src/prompts/` folder of its package, and no prompt file lives anywhere else: system and user prompts, instructions served to clients, and vision, extraction or classification prompts. Values inside a prompt come from constants with `${CONSTANT}` interpolation, never hard-coded.
- A prompt file exports only text (strings, templates, objects or arrays of text, and functions that return text). It imports only constants, enums and types, and never the network.
- The `prompt-file` rule of the `architecture` gate fails a prompt XML tag (`<role>`, `<task>`, `<rules>`, `<examples>`, `<output>`) outside a prompt file, a `system` message whose content is not from a prompt file, and a prompt file that breaks the limits above. The `adapter-prompt-content` rule fails an adapter (`adapters/`) that writes a `system` or `user` message whose content is a literal, a template or an imported prompt: an adapter receives its content as a port parameter, and the business side builds it from the `*.prompt.ts` file.
- Data types (record shapes, options, results, named params) live only in the `types/` folder of a source root (`src/`, `scripts/`, `e2e/`, `test-support/`) or in `adapters/types/` under `src/` (storage shapes that only an adapter imports), as `*.types.ts`, and a file there exports types only, never a value. A port (an interface an adapter implements) stays in its `*-port.ts` file. The `type-file` rule of the `architecture` gate fails a types file outside a source root's `types/` folder, a value exported from one, and an exported type in any other file that is not a port; those ratcheted violations go to zero package by package. The `local-type-file` rule of the `architecture` gate fails a data type (an interface, an object shape, a `Record`, or a union or intersection with one) declared without `export` outside a source root's `types/` folder, so a local type cannot escape the types folder by not being exported; derived aliases (`ReturnType`, `typeof`, `z.infer`, mapped or conditional types) and a plain alias of a named type or a generic instantiation are not data types. The `duplicate-type-name` rule of the `architecture` gate fails a type or interface exported under a name that another file of the same package also exports, in each file that declares it, so one name means one declaration.
- HTTP status codes are defined once, in `libs/core/src/constants.ts` (`HTTP_*_STATUS_CODE`), and every file imports them from there. The `http-status-constant` rule of the `architecture` gate fails a top-level `const` in any file, tests included, whose name contains `STATUS` or `HTTP_` and whose value is a numeric literal from 100 to 599, outside that constants file; name a local constant without those words, or import the core constant.

## Ports and adapters

- A port is a type in `libs/core` with a `system<Name>` implementation in an adapter. Ports are declared where they are consumed; `libs/core` holds the domain only: no vendor name, no SQL, no system default.
- Only the composition roots (`apps/server/src/index.ts`, `apps/server/e2e/worker.ts`, `tools/cli/src/main.ts`) and the adapter files import an adapter or a `system<Name>` implementation. An adapter file lives in the `adapters/` folder of its package's `src/` (`src/adapters/<name>-adapter.ts`), in a package whose `package.json` declares `"akasha": { "role": "adapter" }`; `libs/core` can never declare it. An `*-adapter.ts` or `*-adapters.ts` file outside an `adapters/` folder fails the `adapter-file` rule, and its unit tests live in `test/adapters/` (or `src/adapters/` for a library). An adapter file exports only factory functions and types.
- An adapter is a role, not a name: anything that talks to infrastructure (a Cloudflare type or binding, a Workers RPC base class, a `node:` or `cloudflare:` module) lives in the `adapters/` folder behind a port. The gate checks imports and references, not file names: the `infra-role` rule fails such a reference in an app's business code outside `adapters/`, and `adapter-package-import` fails an app's business code that imports an adapter package. The entry files `apps/server/src/env.d.ts` and `apps/media-container/src/main.ts` are exempt with the composition roots. The `cloudflare-import` rule fails an `@cloudflare/*` or `cloudflare:*` import outside `adapters/` and the entry files, so business code gets ports, never Cloudflare types. The composition root `apps/server/src/index.ts` is subject to the infra rule except for the symbols listed in `COMPOSITION_INFRA_SYMBOLS`. The `tooling-infra` rule fails a runtime import of `node:child_process`, `node:fs`, `node:http`, `node:https` or `node:net`, or of `wrangler` or `miniflare`, in `tools/*` and in an app's `e2e`, `scripts`, `test` and `docker` folders outside `adapters/`.
- Business code never imports from `adapters/`: the `adapter-import-direction` rule fails a relative import that reaches an app's `src/adapters/` folder from outside it. Only the composition root (`index.ts`), the entry files and the adapters themselves do. Business code receives the ports it needs through `ServerStores` (`server-stores.ts`), which the `adapters/server-stores.ts` builder fills from `env` once per request.
- A provider name stays in its adapter: the `vendor-name` rule of the `architecture` gate fails `Jev`, `TypeSafe`, `OpenRouter`, `qwen`, `whisper`, `workers ai` and `cloudflare ai` in `libs/core` and in the production code of `apps/server`, except in `src/adapters/`, `configuration.ts`, `env.d.ts`, `vitest.config.ts` and the composition roots. Business code names the role (`sourceVerifier`, `VerificationLocale`), not the vendor.
- **V. Vendor only in adapters.** Outside `adapters/` folders and accepted adapter packages, no file name, import, exported name or type may contain vendor vocabulary (`d1`, `r2`, `kv`, `workers-ai`, `durable-object`, `openrouter`, `typesafe`, `jev`, `cloudflare`, `McpServer`). Local tools (`docker`, `ffmpeg`, `magick`, `poppler`, `wrangler`) are allowed only in adapters and test roots. Exemptions are listed by symbol in the gate, never by file. Existing violations are counted in `tools/architecture/architecture-ratchet.json`, which can only shrink.
  - Right: `apps/server/src/adapters/embedder-adapter.ts` owns the Workers AI call; business code imports only the port type.
  - Wrong: `apps/server/src/workers-ai-embedding.ts` exporting `workersAiEmbedding`.
- **W. Adapters only invert dependencies.** A file in `adapters/` may import `@akasha/*` packages, external packages and constants, and files of its own `adapters/` folder. A runtime import of the app's own business code (a relative import outside `adapters/`) fails the gate; business policy does not belong in an adapter.
  - Right: `import { instantOf } from '@akasha/core';` in an adapter.
  - Wrong: `import { instantOf } from '../time';` in an adapter.
- **X. Decisions are decorators over the port, outside `adapters/`.** Retry, backoff, circuit breaking and error classification are decisions: they live in a module outside `adapters/` as a decorator over the port (`withRateLimitRetry({ fetcher, backoff, ... })`), and the adapter does only I/O. A composition root only composes them over the adapter, through one composition function that production and tests both call. No gate detects this by form, so reviewers check it.
  - Right: `libs/client/src/retry-fetcher.ts` wraps a `Fetcher`; `tools/cli/src/provider-fetcher-composition.ts` composes it for `main.ts` and the tests.
  - Wrong: a `withRateLimitRetry` or a circuit breaker in `libs/client/src/adapters/`.
- A parameter never defaults to a system implementation, and only a composition root or an adapter reads the whole environment (`NodeJS.ProcessEnv`, `Env`, `Cloudflare.Env`) or `env.<binding>`.
- In `apps/` and `libs/` source: no `as unknown as`, no `?? ''`, `?? 0`, `?? []` or `?? {}` fallback, no assignment to `registerTool`, and no exported type that repeats a core port name.
- Enforced by the `architecture` gate's `import`, `deep-import-adapters-only`, `forbidden-api`, `system-default`, `sql-now`, `network`, `host`, `processor`, `adapter-file`, `adapter-prompt-content`, `dependency`, `vendor-name`, `cast`, `fallback`, `patch`, `graph-edge-read`, `handoff-attachment-isolation`, `mcp-sdk-isolation`, `environment`, `port-shadow`, `infra-role`, `tooling-infra`, `composition-neutrality`, `cloudflare-import`, `adapter-package-import`, `adapter-import-direction`, `adapter-folder-import`, `vendor-vocabulary`, `adapter-dependency`, `adapter-core-import`, `production-test-import` and `database-access` rules. `handoff-attachment-isolation` keeps handoff attachments apart from memory: a search, person, timeline, brief, edge, enrichment, export, lexical, vector or embedding module may not import the handoff attachment modules, and a handoff attachment module may not import those memory modules. `graph-edge-read` fails a call to a graph edge read (`neighborEdges`, `edgesBetween`, `reachedPath`, `edgesByIds`) that does not pass `ignoredChunkKinds`, so every edge read goes through the owner's visibility filter. `adapter-folder-import` fails a file that imports a module of an `adapters/` folder by its path, unless the file is an adapter, a composition root, a test helper under `test/`, a test with the same name as the adapter, or a package entry that only re-exports it. `adapter-core-import` fails an adapter that imports a function of `@akasha/core` at runtime, so a use case or a paging loop is called by the caller, never by the adapter; types, constants, enums and error classes are allowed. Existing exceptions are ratchet entries in `tools/architecture/allow-list.json`, each with its area; the list only shrinks.
- Database access happens only in an adapter: `database-access` fails a file outside an `adapters/` folder or a `libs/` adapter package that names a database type or API (`D1Database`, `SqlDatabase`, `.prepare(`, `.storage.sql`) or holds an SQL statement literal. A composition root may only name the binding type to build the adapter; a query there fails. Apps are not exempt. [ADR 0043](docs/adr/0043-database-access-only-in-adapters.md).
- Enforced by the `architecture` gate's `import`, `deep-import-adapters-only`, `forbidden-api`, `system-default`, `sql-now`, `network`, `host`, `processor`, `adapter-file`, `adapter-prompt-content`, `dependency`, `vendor-name`, `cast`, `fallback`, `patch`, `graph-edge-read`, `handoff-attachment-isolation`, `mcp-sdk-isolation`, `environment`, `port-shadow`, `infra-role`, `tooling-infra`, `composition-neutrality`, `cloudflare-import`, `adapter-package-import`, `adapter-import-direction`, `adapter-folder-import`, `adapter-barrel-import`, `vendor-vocabulary`, `adapter-dependency`, `adapter-core-import` and `production-test-import` rules. `handoff-attachment-isolation` keeps handoff attachments apart from memory: a search, person, timeline, brief, edge, enrichment, export, lexical, vector or embedding module may not import the handoff attachment modules, and a handoff attachment module may not import those memory modules. `graph-edge-read` fails a call to a graph edge read (`neighborEdges`, `edgesBetween`, `reachedPath`, `edgesByIds`) that does not pass `ignoredChunkKinds`, so every edge read goes through the owner's visibility filter. `adapter-folder-import` fails a file that imports a module of an `adapters/` folder by its path, unless the file is an adapter, a composition root, a test helper under `test/`, a test with the same name as the adapter, or a package entry that only re-exports it. `adapter-core-import` fails an adapter that imports a function of `@akasha/core` at runtime, so a use case or a paging loop is called by the caller, never by the adapter; types, constants, enums and error classes are allowed.
`adapter-barrel-import` fails a file that imports, through another package's barrel, a name defined in that package's `adapters/` folder. The exemptions are the same as `adapter-folder-import`, plus files under an `e2e/` folder, which wire the real pieces together. Type-only imports are allowed. Other tests count, so they should use a fake. Existing exceptions are ratchet entries in `tools/architecture/allow-list.json`, each with its area; the list only shrinks.
Existing exceptions are ratchet entries in `tools/architecture/allow-list.json`, each with its area; the list only shrinks.
- SQL stays out of `libs/core`: the `no-sql-in-core` architecture rule is registered and its detector is tested, but it is not wired into the gate until the storage port plan lands its last PR ([ADR 0036](docs/adr/0036-core-holds-no-storage-engine.md)).

## Tooling

- `.mcp.json` (Claude, Cursor) and `.codex/config.toml` (Codex) declare the same MCP server: `context7`.
- One source per agent surface, thin adapters per tool ([ADR 0001](docs/adr/0001-harness-single-source-in-agents.md)).
- `pnpm verify` is the local gate; `scripts/verify-gates.tsv` maps paths to gates.
- **Ratchet conflicts.** `tools/architecture/architecture-ratchet.json` conflicts on merges of main. Never merge it by hand: take either side, run `npm run ratchet` in `tools/architecture` (it regenerates the file from the merged code), run `npx prettier --write tools/architecture/architecture-ratchet.json`, then run `npm test` in `tools/architecture`. The test `raises no ratchet count over the merge base` must pass: a rule absent from the base's `Rule` enum may carry its violations, and a rule in that enum may not gain entries or raise a count. If it fails, fix the code, not the ratchet.
- The `architecture` gate (`pnpm --filter @akasha/architecture test`) runs on every change and in CI (`ci-ok` requires it). To add a port, follow [ADR 0030](docs/adr/0030-dependency-rule-and-composition-root.md#how-to-add-a-port): declare it in `libs/core` with its `system<Name>` implementation, list it in the ports table, write adapters in a `*-adapter.ts` file in a package that declares `"akasha": { "role": "adapter" }`, exporting only factory functions, and build it at the composition root. A direct call to `fetch`, a timer, `Date.now`, `Math.random`, `randomUUID` or an `env.X` binding anywhere else fails the gate. A new exception needs an entry in `tools/architecture/allow-list.json` with the ADR that accepts it; the list may only shrink. Its rules are `import`, `forbidden-api`, `system-default`, `sql-now`, `network`, `host`, `processor` and `dependency`.
- No third party in `libs/core`; outbound I/O only in the registered processor adapters, and every outbound host is a registered processor. Enforced by the `architecture` gate's `network`, `host`, `processor`, `adapter-file`, `vendor-name` and `dependency` rules ([ADR 0035](docs/adr/0035-no-third-party-in-the-core.md)). Composition roots (`apps/server/src/index.ts`, `apps/server/e2e/worker.ts`) hold only wiring: the `root-content` rule flags any other exported domain logic in them. `@akasha/core/test-support` (the port contract suites) is imported from test files only, enforced by the `test-support` rule. Every `fake-*.ts` module and every `fake`/`memory` factory that returns an exported port type needs a `*.contract.test.ts` that imports it, enforced by the `contract-suite` rule; the few exclusions (HTTP and MCP test doubles, and two fakes without a suite yet) are listed with reasons in the rule.
- Locale and timezone: the `locale` rule flags literal zones, tags and `UTC`, and locale calls without a locale argument, outside `libs/core/src/locale.ts`; calendar day math takes a `timeZone` (ADR 0038).
- Command line text: the `user-text` rule flags a prose literal in every CLI module (`tools/cli/src`, except `fake-*`, `markdown.ts` and `watch-launchd.ts`); reports, errors (`CommandFailure`), usage, progress, install steps and sign-in pages come from the output text catalogue with named values (ADR 0038).
- Storage statements stay in the store: the `statement-import` rule flags an `apps/` file that imports a `...Statement` or `...Statements` builder from `@akasha/store-sqlite`; apps reach the store through repositories and unit of work operations.
Vendors that receive product data, generated from the processor registry:

<!-- generated:processors -->
- **TypeSafe** (api.typesafe.ai): receives the first 90,000 characters of each text the Jev verifier checks, with its questions on domain, sensitivity and injection; only when `TYPESAFE_API_KEY` is set: on `remember`, on imported items that set `verify`, on `verify_sources`, and on the text extracted from media when verification was asked for that source.
- **Cloudflare Workers AI** (your Cloudflare account, through its AI binding): receives document, image and audio bytes to read, and the text of every source chunk and every search query to embed; when a document, image or audio file is read, when a source chunk is embedded, and on every search.
- **Cloudflare Containers** (your Cloudflare account, through the media container binding): receives the original bytes of video, long audio, scanned PDFs, HEIC, TIFF and oversized images to prepare as renditions; only for media that needs preparation.
- **OpenRouter** (openrouter.ai): receives the text of each eligible source, with CPF, CNPJ, phone numbers and long digit runs replaced, one window of it per call, with the edge extraction prompt; only when `OPENROUTER_API_KEY` is set: on eligible sources of boxes that are neither intimate nor secret, after they are imported or remembered.
<!-- /generated:processors -->

- `pnpm docs:generate` rewrites the generated sections of the docs from the code; `pnpm docs:check` (the `docs` gate) fails when they, a link, a decision record or a stated fact drifts.
