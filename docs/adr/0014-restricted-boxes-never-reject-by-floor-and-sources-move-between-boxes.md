# 0014. Restricted boxes never reject by floor, and the owner moves sources between boxes

- Status: Accepted
- Date: 2026-12-17
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [ADR 0003](0003-jev-flags-never-changes-data-the-floor-only-rises.md), [ADR 0008](0008-boxes-and-relationships-inside-one-owner.md), [ADR 0009](0009-per-connection-box-selection-and-passkey-approval-for-restricted-boxes.md), [ADR 0010](0010-import-provenance-and-media-in-r2.md)

## Context

Intake rejected content whose keyword floor was above the box sensitivity and suggested an open box that fits. For a restricted box that is backwards: access to it is already gated per connection by a passkey, so pushing text out of it into a less protected box lowers its protection. An import of the owner's archive re-routed 23 sources planned for restricted boxes (finance, diary) into open default boxes this way. Separately, the owner had no way to move a source between boxes: the only path was `forget` plus re-import, which loses ids, relationships, media links and verification.

## Decision

- **Restricted boxes accept raised content.** When the floor of the text is above the sensitivity of a restricted box, `remember` and `import_sources` store it at the box's sensitivity, add the divergence `sensitivity floor <floor> above restricted box <slug>` to the source and write one extra audit row with that text. Nothing is rejected and no box is suggested. Open boxes keep the rejection and `suggestedBox`. The floor still only rises for open boxes ([ADR 0003](0003-jev-flags-never-changes-data-the-floor-only-rises.md)); a restricted box is the owner's explicit statement that the box, not the keyword floor, is the protection.
- **`move_sources` (owner only).** Input `sourceIds?` and `externalReferences?` (at most 50 each) and `toBox`. It moves each source, and in the same transaction every dependent row: facts, edges, commitments, evidence, the enrichment queue, the search index, with the box, domain and sensitivity of the target box. Source ids, fact ids, edge ids, media links (`source_media`) and verification rows are untouched, since none of them carries a box. A superseded version moves with its current one so the version chain and the unique external reference stay in one box. The answer is one result per request (`moved`, `unchanged`, `error`); a source whose content hash or live external reference already exists in the target is an `error` and nothing of it moves. A box the connection cannot see, or an archived target, is refused. Like every owner tool it is refused to a connection limited to some boxes.
- **Shared entities never leak.** Entities and aliases belong to a box. After the rows of the moving sources are in the target:
  1. An entity that no row still in the original box references, and whose origin source moved, moves with its aliases, keeping its id, unless the target already has an entity of that name.
  2. Any other entity a moving row references (one a source that stays also uses, or one the target already has) is not moved: the target gets its own entity of the same name (an existing one is reused, a merge by name), the moving rows are repointed to it, and the aliases that the moving source introduced are copied over and removed from the original. The original entity, its aliases and its other rows stay in the original box, so nothing the staying sources know crosses.
  3. An original entity left with no reference whose origin moved is deleted, unless an identity link names it.
  An edge that would duplicate one in the target after a merge by name is dropped.
- **Moving out is allowed and audited.** Moving from a restricted box to an open one, or to a lower sensitivity, is allowed for the owner. Every moved source gets an audit row in the target box (`moved from <slug> to <slug>`, with `; lowered protection` when the move leaves a restriction or lowers the sensitivity).
- `akasha move --to <box> (--source-id <id> | --reference <external reference>)...` calls the tool in batches of 50, prints the counts and lists the failures, and exits non-zero when any failed.

## Alternatives considered

| Option | Pros | Cons | Why not |
| ------ | ---- | ---- | ------- |
| Keep rejecting in restricted boxes | One rule everywhere | Pushes intimate text into open boxes, which is what happened | The restriction is the protection |
| Raise the stored sensitivity of the source above the restricted box | Matches the floor | The box FK is `(box_id, domain, sensitivity)`: the source cannot live in the box | Impossible without a schema change |
| Move shared entities with the source | Simple | Staying sources would lose their entity, or the entity would show their facts in the other box | Leaks across boxes |
| Refuse to move a source that shares an entity | Nothing copied | Most sources share a person with another | Moves would almost never succeed |
| Copy every entity, delete the original | One path | Entity ids change and identity links break | The in-place path keeps ids where it is safe |
| Forget plus re-import | No new tool | Loses ids, relationships, media links, verification | The reason for this decision |

## Consequences

- A restricted box can hold text whose keywords say it is more sensitive than the box; the divergence and the audit row make that visible, and `akasha verify` still reads it.
- Moving a source copies a person's name (and the aliases that source introduced) into the target box when another source still uses them. That is the minimum the moved facts need to point at; it exposes nothing else of the staying sources.
- Two sources moved in one call share their entities in the target; entities are decided after all rows of the call are in place, so the order of the request does not matter.
- Identity links are not rewritten: a link names entity ids, and an entity that was copied keeps its link on the original.
- A fact's `superseded_by` is not rewritten; a moved fact superseded by a fact that stays keeps the pointer (an id, no content).
- A table added later with a box column or a `source_id` must be added to the move statements and to `forget`.
- Audit rows written before the move stay in the box they were written in.

## Evidence

Server tests `move-sources.test.ts` and `import-sources.test.ts` cover shared and exclusive entities, aliases, edges, media links, verification, version chains, collisions, restricted-to-open audit and the floor in a restricted box; CLI tests cover the command line and batching.

## Revisit when

Entities stop being per-box, or a move needs to be undone (a reverse move already works, but copied entities are then merged by name).
