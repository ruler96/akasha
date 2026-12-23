# 0035. No third party in the core: processors are registered, reached through ports, and checked by the gate

- Status: Accepted; amends [ADR 0030](0030-dependency-rule-and-composition-root.md)
- Date: 2026-12-22
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [ADR 0030](0030-dependency-rule-and-composition-root.md) (the dependency rule), [ADR 0003](0003-jev-flags-never-changes-data-the-floor-only-rises.md) (what the Jev verifier may change)

## Context

ADR 0030 listed `libs/core/src/typesafe.ts` as a violation because it calls `fetch`. Reading the code again, that file holds no call: the TypeSafe request is made by `libs/jev-client`, which receives its `fetch` through a transport, and `libs/core` keeps the pure parts (the verifier port, the response schema, the cost estimate, the error types). What `libs/core` still holds is the TypeSafe URL and the processor registry that names its host.

No gate stops a future third-party call from entering `libs/*`, and none checks the hosts that the code and the Wrangler configuration send data to. The only third party that receives akasha's data is TypeSafe, the Jev verifier, plus the Cloudflare bindings (Workers AI, Containers), which are reached through bindings and not through a URL.

## Decision

1. `libs/core` holds no third-party client. It may hold a processor's pure contract (types, schemas, cost, errors) and its disclosure in the registry `libs/core/src/external-processors.ts`.
2. Outbound network I/O (`fetch`, `WebSocket`, `XMLHttpRequest`, `EventSource`, `sendBeacon`, and the Node network modules in libraries) happens only in a file that a registered processor declares in its `adapterFiles`. The file's name does not grant it. The one exception is `libs/free-port`, a loopback port probe that the end-to-end harnesses use: it sends nothing outside the machine.
3. A third-party processor is used through a port. Only the adapter files may import `@akasha/jev-client`: `libs/jev-client/` and the files named `*-adapter.ts` under `apps/`, `tools/` or `libs/jev-client/`. Only the composition roots may import an adapter file: `apps/server/src/index.ts` (which also holds the production `BrainStore` subclass that wires the Jev verifier), `apps/server/src/config.ts`, `apps/server/e2e/worker.ts` and `tools/cli/src/main.ts`. A `*-adapter.ts` file exports only factory functions and types, and `libs/core` never imports an adapter or holds one.
4. Every host that code or configuration names must be registered: a host of a processor in `REGISTERED_PROCESSOR_HOSTS`, or a sign-in redirect host in `SIGN_IN_REDIRECT_HOSTS`. This covers `http(s)` literals in `apps/server/src` and `libs/*/src`, including a template whose host is static (`https://api.example.com/${path}`) and a concatenation whose static head names a host. A host that is a substitution (`https://${base}/v1`, `'https://' + base`) fails, because nothing can check it. In a `wrangler*.toml`, every string value that parses as a web URL is checked whatever its key, and comma-separated lists are split. The Worker's own route hosts (`routes` patterns) are allowed, since they are the product's own surface. Loopback hosts are exempt. The README processors list is generated from the same registry (`pnpm docs:generate`), so a new host cannot reach the README without its disclosure.
5. The sign-in redirect hosts (`claude.ai`, `claude.com`) are not data processors: the Worker sends nothing to them, and the browser is only redirected. They are kept in their own list, `SIGN_IN_REDIRECT_HOSTS`, and appear in the README in their own section ("Sign-in redirects allowed to"), not in the processors list.
6. Runtime dependencies of the core packages (`apps/server`, `libs/core`, `libs/client`, `libs/media-preparer`, `apps/media-container`) are limited: each `dependencies` entry and each bare import in their `src` must be a workspace package or listed in `tools/architecture/runtime-dependencies.json`. Each listed package says in `acceptedBy` who accepts it. A new SDK, such as `openai` or `@google/genai`, fails the gate until it is added with that note.
7. Composition roots (`apps/server/src/index.ts`, `apps/server/src/config.ts`, `apps/server/e2e/worker.ts`) hold only wiring. An exported function in a root passes only when it receives the binding environment (`env`); a class passes only when it extends a BrainStore or DurableObject base. Factories, helpers and enums live in other modules, and the OAuth wiring lives in `apps/server/src/adapters/oauth-adapter.ts`, an adapter file.

## How it is enforced

The architecture gate (`tools/architecture`, run by `pnpm verify all` and by CI) carries three rules, each with failing fixtures in `tools/architecture/test/architecture.test.ts`:

- `network`: no `fetch` used as a value, no `WebSocket`, `XMLHttpRequest`, `EventSource`, `sendBeacon`, and in libraries no `node:http`, `node:https`, `node:net`, `node:tls`, `node:dgram` or `node:http2`, except in the files that the registry's `adapterFiles` declare (and the loopback probe). Types that name `fetch` (`typeof fetch`) are allowed.
- `host`: the hosts above, checked against the registry.
- `processor`: the `@akasha/jev-client` import, limited to the list in decision 3.
- `dependency`: the runtime allow-list of decision 6, for both the manifests and the imports.
- `root-content`: decision 7. It checks the declarations of a composition root, not the function bodies.

Source is parsed with the TypeScript compiler API (the architecture tool pins TypeScript 5 under the alias `typescript-ast`, because the repository's TypeScript 7 no longer exports that API); Wrangler configuration is parsed with `smol-toml`. The allow-list ratchet is unchanged by this decision: it can only shrink, and this change adds no entry.

## Options rejected

- Keep the text-based gates and widen their regular expressions. Prose and comments produce false positives, and a regular expression cannot see a value reference to `fetch` apart from a type reference.
- Move the TypeSafe client into a separate repository. It would hide the outbound traffic from the gate and from this repository's review.

## Consequences

- `tools/benchmark` is outside the `network`, `host` and `dependency` rules (they cover the product), so its OpenRouter calls are not yet registered. They become registered processors when the benchmark's results are published as product material.
- `libs/free-port` is an exception to decision 2, justified only by its loopback use. It is listed by name in the gate; a second exception needs a new ADR.
- Known limit of `root-content`: it judges a root function by its `env` parameter, not by what its body returns. A function in a root that takes `env` can still carry domain logic, and the AST check cannot tell a binding reader from domain logic without a rule about return values. Review is the check for that case.
- The `acceptedBy` notes in `runtime-dependencies.json` are a first review by the author of this ADR; the owner confirms them when the list changes.

## Reopen when

- A second processor needs a transport that is not HTTP, or a library must call a processor directly. Then the registry, the designated adapters and the gate change together in a new ADR.
