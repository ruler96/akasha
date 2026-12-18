# CLI in bare containers

**Status:** In review
**Tier:** 🟡
**Owner approval:** pending (requested by the owner in program 3, track E; the matrix and the fixes are the request)
**ADRs:** [0017](../../adr/0017-cli-behaviour-in-bare-containers.md)
**Not changing:** the server, its tools and its export format; the CLI's command names and flags. The CLI's Node floor moves to `>=20` in `tools/cli/package.json`.

## Problem

The CLI is developed on a Mac. A stranger may run it on Linux, in a container, without a home directory, Keychain, media tools or locale. Nothing tested that, and the first run in such an environment failed in ways the Mac never showed.

## Goals

- A repeatable matrix (`pnpm --filter @akasha/cli test:docker`) that installs the built bundle in bare images and prints a pass/fail table.
- Every failure the matrix finds is fixed, with a unit test in the normal suite where the fix is in the CLI.

## Data flow

No data-flow change in production. The matrix runs locally: the fake rows against a fake server on an internal Docker network, the real rows against `wrangler dev --local` on the host with a throwaway database. Every fixture is synthetic and created inside the container. The fake server wraps the CLI's own in-process fakes.

## Failure handling

- A missing media tool stops the run with an install hint before anything is uploaded for that item.
- A 5xx on an idempotent PUT is retried a bounded number of times; a POST is not retried for a 5xx.
- A bearer token is only sent over https or loopback.

## Open questions

- Renditions backfill: `attach_media` on items imported before their tools existed is not exercised.
- Extraction success needs Workers AI, which local dev does not have; the real rows check the failure path only.
