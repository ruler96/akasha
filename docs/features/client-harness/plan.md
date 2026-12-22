# Plan: Client harness

**Spec:** spec.md
**Tier:** 🟡 for the server surface; 🔴 for the hook token and any capture hook
**Seam:** the MCP server's initialize instructions, prompts, resources and read tools (`apps/server/src/server.ts`, `prompts.ts`, `resources.ts`, `harness-tools.ts`), and the plugin folder `plugins/claude-code/`.
**Written after the first build:** the status of each phase below is what the code does today, read from `513c8ef` and the files it touched.

**Assumptions (from the spec):**

- The memory protocol is one constant in `libs/core/src/memory-protocol.prompt.ts`. The initialize instructions, the `akasha://protocol/memory` resource and the docs block all read it.
- Hooks never hold a token until ADR 0011 is implemented.

## Phases

| Phase | Spec item | Status | Evidence |
| ----- | --------- | ------ | -------- |
| 1 | Protocol constants, resources and prompts | Built | `513c8ef`: `memory-protocol.ts`, `prompts.ts`, `resources.ts`, `harness-constants.ts` |
| 2 | `status` and `brief` tools, setup check in the docs | Built, the setup check is in `docs/connect-your-ai.md` | `513c8ef`: `harness-tools.ts`, `harness-queries.ts` |
| 3 | Claude Code plugin, skills and hooks | Partly built: plugin, marketplace and three skills are in; only a `SessionStart` hook that prints an instruction is in. The `UserPromptSubmit` recall hook is not | `513c8ef`: `plugins/claude-code/`; ADR 0011 says the same |
| 4 | `akasha-setup` CLI for install and status | Built as `akasha setup` (installs the plugin and runs `whoami`); no separate status command | `tools/cli/src/setup-command.ts` |
| 5 | Stop-time capture, opt-in | Not built | none |
| 6 | Invited people: onboarding section | Not built | none |

## Sequencing

Phase 1 first, because phase 2 reuses the protocol text and phase 3 calls the tools. Phase 3's hooks wait for ADR 0011's hook authentication before any token is read.

## Failure modes

| Phase | What breaks | How I notice | How I back out |
| ----- | ----------- | ------------ | -------------- |
| 1 | The docs block and the constant drift | `memory-protocol.test.ts` and the docs check fail | Regenerate the block from the constant |
| 3 | A hook reads or writes a token | Review against ADR 0011; the shipped hook has no token | Remove the hook from `hooks.json` |

**Steps with no backout:** none built yet beyond phase 3's hook, which is a one-line file.
