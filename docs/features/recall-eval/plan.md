# Plan: Recall eval

**Spec:** spec.md
**Tier:** 🟢
**Seam:** `tools/recall-eval` reuses `tools/cli` for the protocol client, OAuth refresh, rate-limit retry and the export record schema
**Assumptions (decided, owner can override):**

- Search arguments follow the `terms` shape of the current `search` tool.

## File map

| Group | Paths owned                                    | Developer sub-agent |
| ----- | ---------------------------------------------- | ------------------- |
| G1    | `tools/recall-eval`, `tools/cli/src/protocol-client.ts` | `developer-1`       |

## Sequencing

One group.

## Steps

### G1

- [ ] **Step 1:** gold mapping, strategies, metrics, result parsing with their tests
- [ ] **Step 2:** token source, gateway, search runner, search evaluation and report
- [ ] **Step 3:** trace log, proxy and classifier
- [ ] **Step 4:** command line, README and layout line

## Failure modes

| Step | What breaks | How I notice (the concrete signal) | How I back out |
| ---- | ----------- | ---------------------------------- | -------------- |
| 2    | refresh token rotated and not saved | next refresh answers `invalid_grant` | sign in again |

**Steps with no backout:** none

## Z. Prove and ship

- [ ] **Tester briefing:** a developer wrote `tester-briefing.md`.
- [ ] **Tester run:** a fresh `tester` sub-agent executed `test-plan.md` and ticked every box with evidence.
- [ ] **Reviewer:** a fresh `reviewer` sub-agent returned a verdict.
- [ ] **/open-pr:** gates passed, learnings sweep stated, PR opened.
