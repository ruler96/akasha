## Summary

<!-- Two to four sentences: what changed and why. Link the feature folder: docs/features/<slug>/ -->

## Decisions

<!-- ADRs this change depends on or introduces: docs/adr/NNNN-<slug>.md -->

## Data flow

<!-- One Mermaid diagram per data-flow change: what enters, what is stored, who can read it. A change that touches no data states "No data-flow change". -->

```mermaid
flowchart LR
  A[input] --> B[what changed] --> C[what is stored or returned]
```

## Test plan

<!-- Link docs/features/<slug>/test-plan.md and paste the ticked summary: boxes / total, edge cases found, defects fixed. -->

## Review

<!-- Reviewer verdict and the findings that were fixed. -->

## Security

<!-- Security reviewer verdict, verbatim: CLEAR | FINDINGS | NOT APPLICABLE — reason, and the findings that were fixed. -->

## Learnings

<!-- docs/learnings/ files recorded or revisited by this change, or "nothing learned". -->

## Docs sweep

<!-- The table `/docs-sweep` prints: one row per uncompiled surface (READMEs, agent guide, architecture, runbooks, generated sections), each `yes` with the paths it updated or `no` with why the diff leaves it true. -->

| Surface | Affected | Action |
|---|---|---|
| | | |

## Not changing

<!-- What a reader might expect here and deliberately is not. -->

## Merge sensitivity

<!-- Reviewer verdict, verbatim: LOW | MEDIUM | HIGH — reason. LOW → delete the Blast radius and Human checklist sections. -->

## Blast radius

<!-- MEDIUM or HIGH only. What this PR can break and for whom: surfaces touched (OAuth tokens, isolation between owners, MCP tool authorization, passkeys, invites, storage, migrations, deploy, data), who notices first, how to roll back, whether rollback loses data. -->

## Checklist

- [ ] 📝 Spec approved by the owner before building
- [ ] 🗺️ plan.md and test-plan.md exist and the test plan was executed by a tester sub-agent (docs lane excepted)
- [ ] 🔎 Reviewed by a reviewer sub-agent before opening
- [ ] 🔐 Reviewed by a security-reviewer sub-agent before opening
- [ ] ✍️ I agree to the [Contributor License Agreement](CLA.md)
- [ ] 🧪 Tests for every behaviour, red first
- [ ] 🌍 Everything in English; no comments, no `?? default`, no `else`
- [ ] 📚 `/docs-sweep` run: its table is under Docs sweep, and `pnpm docs:check` is green
- [ ] No vendor or infrastructure name in `libs/core`
- [ ] No SQL in `libs/core`
- [ ] Every new outbound host is registered as a processor
- [ ] Every model prompt lives in a `*.prompt.ts` file inside `src/prompts/` (`prompt-file` architecture rule)
- [ ] If the architecture ratchet conflicted on merge, it was regenerated with `npm run ratchet` in `tools/architecture` (not hand-merged), and the no-raise test passes

## Human checklist

<!-- MEDIUM or HIGH only; always the last section. Hand checks a person runs before merging, one box each, concrete: open X as Y and expect Z; run the rollback once; confirm the migration on a copy of production data. The agent writes these and never ticks them. -->

- [ ] 
