# The benchmark takes its fetcher from the entry point

**Status:** In review
**Tier:** 🟢 (tools only; no runtime, owner, storage or auth change)
**Owner approval:** not required
**ADRs:** [0030](../../adr/0030-dependency-rule-and-composition-root.md)
**Not changing:** request shapes, pricing, the ranking, or what the benchmark writes.

## Problem

`fetchOpenRouterModels`, `fetchAccountUsage` and `runOpenRouter` defaulted their `fetcher` to the global `fetch`, so the network dependency was hidden and tests could only replace it through an optional parameter.

## Goals

- The three functions take `fetcher` as a required parameter.
- The entry points pass the fetcher explicitly through `systemFetcher()`.

## Design

- `tools/benchmark/src/adapters/node-adapters.ts` exports `systemFetcher()`; it is an adapter file, so the forbidden-API gate does not apply to it.
- `estimate-cost.ts` and `run-openrouter-benchmark.ts` pass `systemFetcher()`.
- The three `fetch` allow-list entries for those files and `openrouter*.ts` are removed; the maximum drops to 126.

## Failure handling

None at runtime. A missing `fetcher` is a type error at compile time.
