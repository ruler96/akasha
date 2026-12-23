# 0041. One person across boxes, with names, facts and edges kept in their box

- Status: Accepted
- Date: 2026-12-23
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [ADR 0008](0008-boxes-and-relationships-inside-one-owner.md) (the box model this amends), [ADR 0009](0009-per-connection-box-selection-and-passkey-approval-for-restricted-boxes.md) (grant box sets), [the unified entities design](../features/unified-entities/spec.md)

## Context

ADR 0008 made `entities` unique per (canonical name, box). A person known in two boxes is two rows with their own facts, so `person`, `neighbors` and `path` return the same person split in two. The owner decided on 2026-12-23: one person only in the graph, respecting the boxes.

ADR 0008 kept separate rows for a reason: a single shared row would expose its name and existence to every reader of any of its boxes, even a restricted one. The decision below keeps that protection by storing everything a box knows about a person in a row tagged with that box, and by reading only the rows the connection can see.

The current model, as read in `libs/core/src/boxes-schema.ts`, `libs/store-sqlite/src/graph-statements.ts`, `graph-read-statements.ts`, `role-statements.ts`, `source-move-repository.ts`:

- `entities(id, canonical_name, kind, origin_source_id, domain, sensitivity, box_id)`, unique (canonical_name, box_id).
- `entity_aliases(normalized_alias, alias, entity_id, origin_source_id, box_id)`, primary key (normalized_alias, entity_id).
- `facts`, `edges`, `commitments`, `evidence` reference entities by id and carry `box_id`. `edges` is unique on (from, to, relation, valid_from).
- `identity_links(entity_a_id, entity_b_id, confirmed_at)` holds owner-confirmed same-person pairs between boxes. `identity_of` returns the other side's box slug when the reader sees it.
- `merge_entities` refuses entities in different boxes, moves every reference to the surviving row and moves the identity links.
- `move_sources` copies the entities a source references into the target box and repoints the references (`sharedEntitiesStatements`, `exclusiveEntitiesStatements`), then deletes orphans.
- `forget` deletes the source's rows and then the entities nothing references.
- Edge reads take `from` and `to` names from `entities.canonical_name`, the entity's own row, and `entityByAlias` returns the entity's `domain`, `sensitivity` and `box_id`.

## Decision

- **One entity per owner.** `entities` holds one row per person or organization, with `id` and no box, domain or sensitivity. Everything box-specific moves to a child table.
- **Names per box.** `entity_names(entity_id, box_id, name, normalized_name, kind, domain, sensitivity, origin_source_id, created_at)` holds the name and kind the person has in each box. A row exists for each box that references the entity. Invariant: every fact, edge, commitment, evidence row and alias that references an entity from box B has an `entity_names` row for (entity, B). A reader sees an entity only through a name row in a box the reader can see.
- **Aliases keep their box.** `entity_aliases` primary key becomes (normalized_alias, entity_id, box_id), so one alias text can exist in two boxes for the same person.
- **Edges keep their box in the key.** `edges` unique key becomes (from, to, relation, valid_from, box_id), so the same relation in two boxes is kept in both.
- **Facts, edges, commitments and evidence stay tagged with their box.** Their `box_id` does not change. A move (`move_sources`) changes `box_id` of the source's rows and moves its name rows to the target box.
- **Display name.** A reader sees the name from the visible name row in the box with the most mentions (evidence rows of that entity in that box). Ties go to the oldest name row. Only visible boxes are counted, so a hidden box never changes the name shown. `kind` is per name row, so two boxes can disagree about a kind without the rows being merged.
- **Identity links are removed.** Confirmed pairs in `identity_links` become merges in the migration. `link_identity` becomes an owner-only merge. `identity_of` returns the boxes where the person is visible to the reader and no others.
- **Automatic merges are marked and reversible.** Every redirect records `merge_origin` (`identity_confirmed`, `exact_full_name`, `owner_approved`) and `review_state` (`merged_automatically_not_reviewed`, `reviewed_by_owner`, `not_applicable`), never null. An owner `unmerge` restores the per-box rows, facts, edges and aliases of a migration merge without loss.
- **Redirects keep old ids working.** `entity_redirects(legacy_entity_id, legacy_box_id, entity_id, merge_origin, review_state, migration_run)` maps every id a client may have seen before to the unified id. A redirect resolves only when the reader sees the legacy box. Otherwise it returns not found.
- **Writes attach only through visible names.** A write in box B attaches to a unified person only when a name row the writer can see matches the name, and then adds the name row for B. When the only match is in a box the writer cannot see, the write creates a new person and does not report the hidden match. The owner later merges the two from the owner's review list.
- **Migration merges only what is exact.** Automatic merges are limited to the owner's confirmed identity links, and to people with an exact full canonical name: at least two tokens, kind person, equal after case and accent normalization, in at least two boxes, with no box holding two entities of that name. Everything else (one-token names, alias-only matches, companies, ambiguous clusters) goes to an owner review list and merges only after approval. Migration is idempotent: it records every decision in `entity_redirects` and skips anything already recorded.

## Alternatives considered

| Option | Pros | Cons | Why not |
| ------ | ---- | ---- | ------- |
| Keep one row per box and add a `person_id` column | no rebuild of entity references | every read still joins per box, two keys to keep in step, `path` still walks split nodes | the split is the problem the owner asked to fix |
| One shared row with box-free names | simplest reads | the name and existence of a hidden box leak to every reader | ADR 0008's leak, repeated |
| Merge every exact name match automatically | one person at once | two different people with the same name in two boxes become one, which is a guess | the owner asked that nothing merge on a guess |
| Keep `identity_links` and add the unified row beside it | no migration of links | two sources of truth for "same person" | the link is replaced by the merge it describes |

## Consequences

- Reads change shape: candidates carry a visible name instead of the entity's own `domain`, `sensitivity` and `box_id`. Clients keep their tool names and argument shapes.
- Entity ids change for people who were split. Redirects keep old ids resolving for readers who could see them before, and new ids never reuse a legacy id.
- The migration is a table rebuild on the pattern of ADR 0008 (backup, drop, rebuild, restore), inside one transaction.
- Automatic merges are visible to the owner as a count in `brief` and `status`, and each can be unmerged until a later merge touches the same person.
- A write can create a second row for a person the writer cannot match. The owner sees these in the review list and merges them.
- Owner-only lists and counts (the review list, the merged-automatically count) never reach a connection that is not the owner.

## Evidence

- To be added with the implementation PRs: store tests for the visibility matrix on name rows, the migration on a seeded two-box database run twice, and the two-connection end-to-end suite listed in the test plan.

## Revisit when

- An owner needs a person to be visible in a box where they have no name row.
- Alias-only matches need automatic merging.
- Boxes can be deleted rather than archived, so name rows need cascade rules.
