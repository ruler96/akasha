# Session handoff across AIs

**Status:** Building
**Tier:** 🔴 (touches owner isolation, box visibility and storage)
**Owner approval:** approved 2026-12-21 (delegated to track-s by team-lead)
**ADRs:** [0032](../../adr/0032-session-handoffs-are-box-scoped-rows-in-the-owner-object.md)
**Not changing:** sources, facts, the enrichment queue, search ranking, the box model and the passkey approval flow.

## Problem

The owner starts a task in one AI (for example Claude Code) and wants to continue in another (Grok routines, the Claude app on the phone, ChatGPT) with the working state: the goal, what is decided, what is done, what is next and what is open. Today he re-explains it.

## Goals

- `handoff`: the sending AI writes a handoff into a box chosen like `remember`.
- `handoffs`: list the open handoffs the connection can see, newest first, paged.
- `resume_handoff`: return the full handoff, the titles of the sources it references that the connection can read, and record a pickup by the calling model.
- `close_handoff`: close a handoff so it is no longer listed or resumed.
- `brief` shows the count of open handoffs and the newest title.
- Export and restore carry handoffs.
- The protocol and the Claude Code plugin tell the AI what "handoff", "passa pra outra IA", "continua de onde parei" and "pega o handoff" mean.

## Non-goals

- Handoffs across owners, or shared with a person.
- Automatic expiry. A handoff stays open until someone closes it.
- A new access model: visibility is the box visibility of ADR 0008 and 0009.

## Data flow

1. `handoff`: the connection's role and grant set choose the box by slug (visible, not archived, domain matches). The server runs `assessIntake` on the joined text and title, takes the higher sensitivity, requires it to equal the box sensitivity, keeps only the source ids the writer can read with `readableSourceStatement`, and inserts the row. Result: `{ handoffId, sensitivity, injectionSuspected }`, and nothing about dropped source ids.
2. `handoffs`: `boxVisibility` joined to `handoffs.box_id`, `closed_at IS NULL`, `id < beforeId` when given, ordered by id descending, `limit` rows. Result items carry title, box slug, target hint, model, sensitivity, injection flag, instant, count of stored referenced ids (the writer could read them when the handoff was written) and pickup count.
3. `resume_handoff`: the same visibility filter for one id. Stored source ids are read again with `readableSourceStatement` for the caller's scope; unreadable ones are left out silently. A pickup row is inserted and the history trimmed to `HANDOFF_PICKUP_HISTORY_LIMIT`. Result carries the handoff, the readable sources (`sourceId`, `title`, `box`) and the pickups.
4. `close_handoff`: the same visibility filter; sets `closed_at`.
5. All results go through `resultWithSource`, so the text is untrusted data.

## Failure handling

- Box not found, archived or not visible: the same message as `remember` (`Box not found`).
- Domain mismatch: `Box <slug> is for domain <domain>`.
- Sensitivity mismatch: `The handoff needs sensitivity <x>, which does not fit box <slug>`.
- Unknown, closed or invisible handoff: `Handoff not found`. The three cases are identical on purpose.
- Empty or oversize fields: rejected by the zod schema before any write.

## Interfaces

- Tools: `Tool.Handoff`, `Tool.Handoffs`, `Tool.ResumeHandoff`, `Tool.CloseHandoff` in `libs/core/src/tool.ts`.
- Constants: `HANDOFF_ITEMS_MAX_COUNT`, `HANDOFF_SOURCE_IDS_MAX_COUNT`, `HANDOFF_PICKUP_HISTORY_LIMIT`, `HANDOFF_LIST_LIMIT` in the server constants; the text limits reuse `TEXT_MAX_LENGTH` and `TITLE_MAX_LENGTH`.
- Storage: migration appended to `SCHEMA_MIGRATIONS` (`HANDOFFS_SCHEMA_SQL`).
- Export kinds: `ExportRecordKind.Handoff`, `ExportRecordKind.HandoffPickup`.

## Open questions

None for the owner. Decided in ADR 0032: sensitivity must equal the box's sensitivity (no divergence, no hold); any visible connection may resume and close; pickup history keeps the newest 20.
