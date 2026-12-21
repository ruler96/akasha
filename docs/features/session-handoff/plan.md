# Plan: Session handoff across AIs

**Spec:** spec.md
**Tier:** 🔴
**Seam:** `libs/core/src/schema-migrations.ts` (append), `libs/core/src/tool.ts`, `apps/server/src/write-tools.ts` and `read-tools.ts` pattern, `apps/server/src/harness-tools.ts` (brief), `libs/core/src/export-records.ts` and `restore-records.ts`.
**Assumptions (decided, owner can override):**

- Sensitivity equals the box sensitivity; a mismatch is rejected (ADR 0029 decision 2).
- Any visible connection may resume and close (ADR 0029 decision 5).
- Pickup history keeps the newest 20 per handoff (ADR 0029 decision 6).

## File map

| Group | Paths owned | Developer sub-agent |
| ----- | ----------- | ------------------- |
| G1    | `libs/core/src/handoff-*.ts`, `libs/core/src/schema-migrations.ts`, `libs/core/src/tool.ts`, `libs/core/src/index.ts`, `libs/core/src/export-records.ts`, `libs/core/src/restore-records.ts`, `libs/core/src/restore-statements.ts` | track-s (lead) |
| G2    | `apps/server/src/handoff-tools.ts`, `apps/server/src/handoffs.ts`, `apps/server/src/constants.ts`, `apps/server/src/harness-tools.ts`, `apps/server/src/server.ts` | track-s (lead) |
| G3    | `docs/connect-your-ai.md`, `libs/core/src/memory-protocol.ts`, `plugins/claude-code/skills/akasha-handoff/`, `plugins/claude-code/README.md`, `docs/features/session-handoff/` | track-s (lead) |

## Sequencing

G1 first (tables and statements), then G2 (tools), then G3 (text and docs). Tests are committed red before each group's implementation.

## Steps

Author this list with every box empty. A sub-agent ticks its own line. A wrong step is struck through with the reason, not deleted.

### G1

- [ ] **Step 1:** red tests for the handoff statements and the migration (`libs/core/src/handoff-statements.test.ts`), committed alone.
- [ ] **Step 2:** migration `HANDOFFS_SCHEMA_SQL` appended; `handoff-statements.ts` with insert, visible list, visible one, pickup insert and trim, close, and the brief count; `Tool` enum entries.
- [ ] **Step 3:** red then green export and restore kinds (`export-records.test.ts`, `restore-roundtrip.test.ts` additions).

### G2

- [ ] **Step 4:** red tests `apps/server/test/handoffs.test.ts` for each tool, the visibility matrix, reference dropping, injection flag, pickup history, brief count; committed alone.
- [ ] **Step 5:** `handoff-tools.ts` registers the four tools; `handoffs.ts` holds the shared box and reference helpers; `harness-tools.ts` adds the brief count.

### G3

- [ ] **Step 6:** `memory-protocol.ts` and `docs/connect-your-ai.md` protocol block updated; `plugins/claude-code/skills/akasha-handoff/SKILL.md` added; `pnpm docs:generate` run for the tools table and CLI usage.

## Failure modes

| Step | What breaks | How I notice (the concrete signal) | How I back out |
| ---- | ----------- | ---------------------------------- | -------------- |
| 2    | Migration edits an applied entry | `brain-schema.test.ts` fails | Append a new migration instead |
| 5    | A handoff id leaks across boxes | isolation tests: invisible id returns `Handoff not found` with the same text as unknown | Restore the visibility filter on that statement |
| 5    | Referenced source title leaks on resume | resume test with a source in a restricted box | Re-run `readableSourceStatement` with the caller scope |
| 6    | Generated docs drift | `pnpm docs:check` | `pnpm docs:generate` |

**Steps with no backout:** none (the migration is append-only and rows can be closed).

## Z. Prove and ship

- [ ] **Tester briefing:** a developer wrote `tester-briefing.md`.
- [ ] **Tester run:** a fresh `tester` sub-agent executed `test-plan.md` and ticked every box with evidence.
- [ ] **Reviewer:** a fresh `reviewer` sub-agent returned a verdict; refutation of the three riskiest claims is recorded in `test-plan.md`.
- [ ] **/open-pr:** gates passed, learnings sweep stated, PR opened.
