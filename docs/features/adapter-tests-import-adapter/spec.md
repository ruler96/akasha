# An adapter is importable by its own unit test and by contract tests

**Status:** In review
**Tier:** 🟢 (architecture gate rule only; no runtime code)
**Owner approval:** not required
**ADRs:** [0030](../../adr/0030-dependency-rule-and-composition-root.md)
**Not changing:** the rule that only composition roots import adapters into product code.

## Problem

The processor import rule flags any import of a `-adapter` module outside a composition root, including the adapter's own unit test and contract suites. That blocks the contract tests that prove an adapter honours its port, and it kept three ratchet entries that were only there for the adapter's own test.

## Goals

- `<name>-adapter.test.ts` may import `<name>-adapter`.
- Any `*.contract.test.ts` may import an adapter.
- Every other import stays flagged.

## Design

`processorImportViolationsOf` excludes an adapter specifier when the file is a contract test, or when the file ends in `-adapter.test.ts` and the specifier's basename matches the file's basename.

## Failure handling

A test of another name, or a source file, that imports an adapter is still a violation. Red fixtures in `tools/architecture/test/architecture.test.ts` pin both sides.
