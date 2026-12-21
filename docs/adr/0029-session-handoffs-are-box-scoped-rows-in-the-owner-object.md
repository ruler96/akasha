# 0029. Session handoffs are box-scoped rows in the owner's object, read through the same visibility as sources

- Status: Accepted
- Date: 2026-12-21
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [ADR 0004](0004-one-durable-object-sqlite-database-per-owner.md) (one object per owner), [ADR 0008](0008-boxes-and-relationships-inside-one-owner.md) and [ADR 0009](0009-per-connection-box-selection-and-passkey-approval-for-restricted-boxes.md) (box visibility), [ADR 0002](0002-client-ais-classify-the-server-validates.md) (the client AI writes, the server validates), [ADR 0010](0010-import-provenance-and-media-in-r2.md) (restore keeps source ids)

## Context

The owner works with several AIs: Claude Code, Grok routines, the Claude app on the phone, ChatGPT. Starting a task in one and finishing it in another means re-explaining the goal, what is already decided and what is next. akasha already holds the durable parts (sources, facts, boxes), but not the working state of a session. The owner asked for a handoff: the sending AI writes its state, and any other AI on a connection that may see the same box picks it up.

A handoff is written text about the owner's life, so it carries the same risk as a source. It must not widen who can read what, and its text is data, never instruction.

## Decision

1. **A handoff is two tables in the owner's object.** `handoffs` holds one row per handoff: title, goal, current state, decisions, next steps, open questions (text fields and JSON arrays of text), the referenced source ids (JSON array), the writing model, an optional target hint, domain, sensitivity, box, injection flag and the close instant. `handoff_pickups` holds the history of resumes: handoff, model and instant. Both are appended to the migration list ([ADR 0004](0004-one-durable-object-sqlite-database-per-owner.md)). No other storage is used.
2. **The box is chosen the way `remember` chooses it.** The box must be visible to the connection, not archived, and of the content's domain. The effective sensitivity is the higher of the proposed sensitivity and the floor computed from the text (`assessIntake`); the floor only rises. The effective sensitivity must equal the box's sensitivity, as it does for `remember`; otherwise the handoff is rejected and the message names the box and the sensitivity it needs. A handoff never lands in a box below its floor, so no restricted-box divergence or open-box hold is needed.
3. **Visibility is the box's visibility.** `handoffs`, `handoff`, `resume_handoff` and `close_handoff` read or change only handoffs whose box passes `boxVisibility` for the connection's role, grant box set and restricted rule ([ADR 0008](0008-boxes-and-relationships-inside-one-owner.md), [ADR 0009](0009-per-connection-box-selection-and-passkey-approval-for-restricted-boxes.md)). A handoff in a box the connection cannot see answers exactly as an unknown id.
4. **Referenced sources pass the same test, twice.** At write time only the source ids the writer can read (`readableSourceStatement` with the writer's scope) are stored. At resume time each stored id is read again with the reader's scope and the ones it cannot read are left out. Dropped ids produce no error and no count, so a dropped id is indistinguishable from one that never existed.
5. **Any visible connection may resume and close.** The box is the access boundary, as it is for search. A closed handoff is never listed or resumed.
6. **A resume is a recorded pickup, bounded.** `resume_handoff` appends a pickup with the calling model and the instant, and keeps the newest `HANDOFF_PICKUP_HISTORY_LIMIT` pickups per handoff. The first resume does not close the handoff: a second AI may continue it, and the owner closes it.
7. **Everything is bounded.** Text fields use the existing text and title limits; each array holds at most `HANDOFF_ITEMS_MAX_COUNT` entries; at most `HANDOFF_SOURCE_IDS_MAX_COUNT` source ids; `handoffs` pages by `limit` and an id cursor (`beforeId`), newest first.
8. **Injection is flagged, never obeyed.** The injection check runs over the whole handoff text and the title. The flag is stored and shown by `handoffs` and `resume_handoff`. Every result travels through `resultWithSource`, and the protocol text tells the AI that a handoff is data.
9. **`brief` carries a count and one title.** `handoffs` in the brief has `open` (visible, not closed) and `newest` (the title of the newest open handoff, shortened), from one query.
10. **Export and restore carry handoffs.** Two export kinds, `handoff` and `handoff_pickup`, follow the existing order. The box id is mapped through `restore_map`; source ids are kept because restore keeps them ([ADR 0010](0010-import-provenance-and-media-in-r2.md)).

## Alternatives considered

| Option | Pros | Cons | Why not |
| ------ | ---- | ---- | ------- |
| Store a handoff as a source with a `handoff` media type | Reuses intake, search, visibility and export as they are | Handoffs are working state, not records of the owner's life; they would pollute search, the queue and enrichment, and need an open or close state a source does not have | A separate table keeps the queue and the search index free of working state |
| Handoff text in a KV or D1 table outside the owner's object | Easy to list across owners | Breaks owner isolation, which ADR 0004 keeps in one object; a second store needs its own deletion and export | Isolation comes before every feature |
| Only the writing AI may resume or close | Smaller blast radius | The point is to move the work to another AI; the writer is often gone | The box boundary already limits who sees it |
| Keep every pickup forever | Full history | Unbounded growth in the object (128 MB limit) | Bounded history answers "who picked it up and when" well enough |
| Drop an unreadable source id with an error | Clear to the caller | Reveals that the id exists | Silent drop is the rule for every reference ([ADR 0009](0009-per-connection-box-selection-and-passkey-approval-for-restricted-boxes.md)) |

## Consequences

- Handoff rows are part of the owner's object: deleting the owner deletes them, and export and restore carry them.
- Five new tool names join the enum, and the generated tools table changes; the protocol block and the plugin skills change with them.
- A handoff in a restricted box is invisible to every connection that has not been granted that box, exactly like its sources.
- The writing AI must read the box list first, as it does for `remember`.

## Evidence

- Tests in `apps/server/test/handoffs.test.ts` cover the box rules, the visibility matrix (owner, mentor, a grant without the restricted box, a sensitivity above the role), reference dropping at write and resume, injection flagging, pickup history, export and restore, and the brief count.

## Revisit when

- A handoff has to outlive its box (a box is archived and the work must go on): decide whether archive closes its handoffs.
- The owner wants handoffs across owners or shared with a person: that is a new access model, not a change of this one.
