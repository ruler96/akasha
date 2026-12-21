# 0029. Dependency rule: libs/core holds no I/O, adapters sit at the edge, and each runtime composes its own dependencies

- Status: Accepted
- Date: 2026-12-21
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [ADR 0004](0004-one-durable-object-sqlite-database-per-owner.md), [ADR 0018](0018-server-prepares-media-in-a-container.md)

## Context

`AGENTS.md` and `libs/core/README.md` say `libs/core` has no I/O, but `libs/core/src/typesafe.ts` calls `fetch`, and `source-vectors.ts` reads `Date.now`. Jev, R2, the clock, randomness and the rate limiter are called directly from the Worker code, so tests can only replace them by subclassing the Worker entry (`apps/server/test/worker-entry.ts`). Nothing states which side of a boundary a new dependency belongs on.

## Decision

- `libs/core` holds domain logic, pure policy and port interfaces. It may not use `fetch`, `setTimeout`, `setInterval`, `Date.now`, `Math.random`, `crypto`, `performance.now` or `process.env`. A static scan test in `libs/core/test/dependency-rule.test.ts` enforces this. Each existing violation is listed in an allow-list with its file, and the test fails when an entry is no longer needed, so the list only shrinks.
- Adapters live at the edge: `apps/server/src/*-adapter.ts` for the Worker, `libs/jev-client` for the TypeSafe HTTP client, `libs/media-preparer` for Node, and `tools/cli` for the command line.
- Each runtime composes its dependencies once, in its entry point or the `BrainStore` constructor. Factories take named parameters. Tests pass fakes through the same factories. Subclass seams are not used.
- A helper that needs a timer or a clock is allowed only in the file that owns it, as an allow-list entry, until a port replaces it.

## Alternatives considered

| Option | Pros | Cons | Why not |
| ---- | ---- | ---- | ---- |
| A dependency injection container | One registry | Workers has no fit for a container, and it hides the graph | Named factories give the same seam with plain code |
| A package per adapter | Hard boundaries | Many packages for small adapters | Too many packages for the repo size |
| Keep I/O in `libs/core` and document it | No change | The docs and the code disagree, and tests keep needing subclasses | Owner rule: the docs state what the code does |

## Consequences

- New ports (`JevVerifier`, `Embedder`, `MediaBlobStore`, `Clock`, `Random`, `RateLimiter`) follow this rule; each one lands in its own pull request.
- The allow-list in `dependency-rule.test.ts` is the progress record for the migration.

## Evidence

- `libs/core/test/dependency-rule.test.ts` scans `libs/core/src` for the forbidden tokens and fails on new violations or stale allow-list entries.

## Revisit when

- A second runtime needs `libs/core`, which changes the composition points.
- A timer port is needed by more than one helper.
