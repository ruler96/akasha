# Plan: Query-guided reading

**Spec:** spec.md
**Tier:** 🟡
**Seam:** `libs/core` owns the passages and the passage search; `apps/server/src/read-tools.ts` only validates, audits and wraps; `tools/recall-eval` reads the new tools in its traces

## File map

| Group | Paths owned | Developer sub-agent |
| ----- | ----------- | ------------------- |
| G1 | `libs/core`, `apps/server`, `tools/recall-eval`, `docs`, `plugins` | `developer-1` |

## Sequencing

One group.

## Steps

### G1

- [ ] **Step 1:** red tests with throwing stubs
- [ ] **Step 2:** passages, source reading, passage search
- [ ] **Step 3:** tools, protocol, docs, telemetry parsing

## Failure modes

| Step | What breaks | How I notice (the concrete signal) | How I back out |
| ---- | ----------- | ---------------------------------- | -------------- |
| 2 | passage search changes a result the owner relied on | `strategy` reads `passage_terms` | revert the commit; no data changed |

**Steps with no backout:** none

## Z. Prove and ship

- [ ] **Tester briefing:** a developer wrote `tester-briefing.md`.
- [ ] **Tester run:** a fresh `tester` sub-agent executed `test-plan.md` and ticked every box with evidence.
- [ ] **Reviewer:** a fresh `reviewer` sub-agent returned a verdict.
- [ ] **/open-pr:** gates passed, learnings sweep stated, PR opened.
