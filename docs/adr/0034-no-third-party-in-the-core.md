# 0034. No third party in the core: processors are registered, reached through ports, and checked by the gate

- Status: Accepted; amends [ADR 0030](0030-dependency-rule-and-composition-root.md)
- Date: 2026-12-22
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [ADR 0030](0030-dependency-rule-and-composition-root.md) (the dependency rule), [ADR 0003](0003-jev-flags-never-changes-data-the-floor-only-rises.md) (what the Jev verifier may change)

## Context

ADR 0030 listed `libs/core/src/typesafe.ts` as a violation because it calls `fetch`. Reading the code again, that file holds no call: the TypeSafe request is made by `libs/jev-client`, which receives its `fetch` through a transport, and `libs/core` keeps the pure parts (the verifier port, the response schema, the cost estimate, the error types). What `libs/core` still holds is the TypeSafe URL and the processor registry that names its host.

No gate stops a future third-party call from entering `libs/*`, and none checks the hosts that the code and the Wrangler configuration send data to. The only third party that receives akasha's data is TypeSafe, the Jev verifier, plus the Cloudflare bindings (Workers AI, Containers), which are reached through bindings and not through a URL.

## Decision

1. `libs/core` holds no third-party client. It may hold a processor's pure contract (types, schemas, cost, errors) and its disclosure in the registry `libs/core/src/external-processors.ts`.
2. Outbound network I/O in `libs/*` lives only in the designated adapter libraries: `libs/jev-client` (the TypeSafe HTTP client) and `libs/free-port` (a loopback port probe that the end-to-end harnesses use; it sends nothing outside the machine).
3. A third-party processor is used through a port. Only the composition roots and the designated adapter files may import `@akasha/jev-client`: `apps/server/src/index.ts`, `apps/server/src/config.ts`, `apps/server/src/brain-store.ts`, `apps/server/e2e/worker.ts`, `apps/server/src/typesafe-jev-verifier.ts` (the verifier adapter) and `tools/benchmark/src/run-jev-benchmark.ts` (the benchmark's composition root).
4. Every `http(s)` URL literal in `apps/server/src` and `libs/*/src`, and every `*_URL` variable in a `wrangler*.toml`, names a host that is registered in `REGISTERED_PROCESSOR_HOSTS`, the union of the hosts in the processor registry. Loopback hosts are exempt. The README processors list is generated from the same registry (`pnpm docs:generate`), so a new host cannot reach the README without its disclosure.
5. `PUBLIC_ORIGIN` (the server's own origin) and `TRUSTED_REDIRECT_URIS` (the browser redirect allow-list) are not outbound endpoints; the host gate reads only `*_URL` variables.

## How it is enforced

The architecture gate (`tools/architecture`, run by `pnpm verify all` and by CI) carries three rules, each with failing fixtures in `tools/architecture/test/architecture.test.ts`:

- `network`: no `fetch` used as a value, no `WebSocket`, `XMLHttpRequest`, `EventSource`, `sendBeacon`, and no `node:http`, `node:https`, `node:net`, `node:tls`, `node:dgram` or `node:http2` in `libs/*/src`, except in the designated adapter libraries. Types that name `fetch` (`typeof fetch`) are allowed.
- `host`: the hosts above, checked against the registry.
- `processor`: the `@akasha/jev-client` import, limited to the list in decision 3.

Source is parsed with the TypeScript compiler API (the architecture tool pins TypeScript 5 under the alias `typescript-ast`, because the repository's TypeScript 7 no longer exports that API); Wrangler configuration is parsed with `smol-toml`. The allow-list ratchet is unchanged by this decision: it can only shrink, and this change adds no entry.

## Options rejected

- Keep the text-based gates and widen their regular expressions. Prose and comments produce false positives, and a regular expression cannot see a value reference to `fetch` apart from a type reference.
- Move the TypeSafe client into a separate repository. It would hide the outbound traffic from the gate and from this repository's review.

## Consequences

- `tools/benchmark` is outside the `network` and `host` rules (they cover the product: `apps/server/src` and `libs/*`), so its OpenRouter calls are not yet registered. They become registered processors when the benchmark's results are published as product material.
- `libs/free-port` is an exception to decision 1, justified only by its loopback use. It is listed by name in the gate; a second exception needs a new ADR.

## Reopen when

- A second processor needs a transport that is not HTTP, or a library must call a processor directly. Then the registry, the designated adapters and the gate change together in a new ADR.
