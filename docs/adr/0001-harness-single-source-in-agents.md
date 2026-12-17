# 0001. The harness has one source under .agents and a thin adapter per tool

- Status: Accepted
- Date: 2026-12-16
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: todz ADR 0001, ported with the harness

## Context

Claude Code, Codex and any agent that reads `AGENTS.md` work on this repository. Each reads instructions, skills, roles, hooks and MCP servers from a different place and format, and Codex reports touched paths as `apply_patch` headers, not `tool_input.file_path`.

## Decision

Every agent surface has one source and a thin adapter per tool:

| Surface      | Source                           | Claude Code                | Codex                           |
| ------------ | -------------------------------- | -------------------------- | ------------------------------- |
| Instructions | `AGENTS.md`                      | `CLAUDE.md` symlink        | native (`GEMINI.md` for Gemini) |
| Process      | `.claude/HARNESS.md`             | linked from `AGENTS.md`    | linked from `AGENTS.md`         |
| Skills       | `.agents/skills/<name>/SKILL.md` | `.claude/skills` symlink   | native                          |
| Roles        | `.agents/roles/<role>.md`        | `.claude/agents/<role>.md` | `.codex/agents/<role>.toml`     |
| Hooks        | `.agents/hooks/*.sh`             | `.claude/settings.json`    | `.codex/hooks.json`             |
| MCP servers  | `.mcp.json`                      | `.mcp.json`                | `.codex/config.toml`            |

Hook scripts read the touched files from either input shape, so one script serves both tools.

## Alternatives considered

| Option                             | Pros                                                | Cons                           | Why not                                           |
| ---------------------------------- | --------------------------------------------------- | ------------------------------ | ------------------------------------------------- |
| One source, thin adapters (chosen) | nothing written twice; hooks and skills tested once | adapters follow format changes |                                                   |
| Copy each surface into `.codex/`   | each tool self-contained                            | copies drift within a week     | duplication is what the repository avoids in code |
| Claude Code only                   | zero extra files                                    | Codex runs without the guards  | the owner uses both                               |

## Consequences

- Codex gets the same guards, skills and roles once the project is trusted. Gap: Codex has no `permissions.deny`, so `.env*` reads there rest on the instructions.

## Revisit when

- Codex ships per-role tool permissions, or a third tool joins.
