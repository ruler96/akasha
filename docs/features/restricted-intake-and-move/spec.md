# Restricted intake and move

**Status:** Building
**Tier:** 🔴
**Owner approval:** approved 2026-12-17 (program 3, Track A)
**ADRs:** [0014](../../adr/0014-restricted-boxes-never-reject-by-floor-and-sources-move-between-boxes.md)
**Not changing:** open-box rejection and `suggestedBox`; the schema (no migration).

## Problem

Restricted boxes rejected content whose keyword floor was above the box, so imports re-routed it to open boxes; and sources could not move between boxes.

## Goals

- A restricted box stores raised content at its own sensitivity, with a divergence and an audit row.
- `move_sources` and `akasha move` move sources with every dependent row, atomically, without leaking shared entities.

## Non-goals

Rewriting identity links or `superseded_by` pointers; moving whole boxes.

## Design

See the ADR. One transaction per call; entities decided in SQL after the moving rows are in place.

## Test strategy summary

See [test-plan.md](test-plan.md).
