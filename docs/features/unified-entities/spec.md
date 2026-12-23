# Unified entities: one person across boxes

Status: proposed. Decision: [ADR 0041](../../adr/0041-one-person-across-boxes.md). Owner decision 2026-12-23: "one person only in the graph, respecting the boxes."

## Problem

The same person is stored once per box. Maria is entity 640 in box 40 and entity 1481 in box 45, so `person`, `neighbors` and `path` return her split in two, and `identity_of` has to reconnect them through a link the owner confirmed.

## Current model

What the code does today, read from `libs/core/src/boxes-schema.ts`, `libs/store-sqlite/src/graph-statements.ts`, `graph-read-statements.ts`, `role-statements.ts`, `source-move-repository.ts` and `libs/core/src/graph-read-model.ts`.

| Table | Box column | Entity reference | Key |
| ----- | ---------- | ---------------- | --- |
| `entities` | `box_id`, `domain`, `sensitivity` | the row itself | (canonical_name, box_id) |
| `entity_aliases` | `box_id` | `entity_id` | (normalized_alias, entity_id) |
| `facts` | `box_id` | `subject_entity_id`, `object_entity_id` | id |
| `edges` | `box_id` | `from_entity_id`, `to_entity_id` | (from, to, relation, valid_from) |
| `commitments` | `box_id` | `owner_entity_id` | id |
| `evidence` | `box_id` | `entity_id` | id |
| `identity_links` | none | `entity_a_id`, `entity_b_id` | (a, b), a < b |

Writes attach to the entity of their own box by name (`ENTITY_BY_LOCATOR_SQL`). `merge_entities` refuses entities in different boxes. `move_sources` copies the entities a source references into the target box and repoints them. `forget` deletes the source's rows, then the entities nothing references.

Reads filter by box with `rowScopeClauseSql` (`libs/store-sqlite/src/box-scope-sql.ts`). Two reads take names from the entity row itself, so a name from a box the reader cannot see can surface: edge `fromName` and `toName` (`EDGE_COLUMNS`), and `owner` in the open and owner commitment reads.

## Target model

- `entities(id, created_at)`: one row per person or organization per owner. No box, domain, sensitivity or name.
- `entity_names(entity_id, box_id, name, normalized_name, kind, domain, sensitivity, origin_source_id)`: the name and kind of the entity in each box. Unique on (entity_id, box_id, normalized_name).
- `entity_aliases`: primary key (normalized_alias, entity_id, box_id).
- `edges`: unique key (from, to, relation, valid_from, box_id).
- `entity_redirects(legacy_entity_id, legacy_box_id, entity_id)`: maps ids from before the migration.
- `identity_links`: dropped after the migration.

Invariant: every reference from box B to an entity has a name row for (entity, B). A reader sees an entity through a name row in a box the reader can see, and never through anything else.

Name shown to a reader: the name in the visible name row with the lowest box id. The name of a hidden box is never read.

## Reads and the box filter

Every read takes the grant's `BoxScope` and applies the same predicate, `boxScopeConditionSql`, to the row that carries the data. A name shown always comes from the row of the box it is shown with.

| Read | Rows read | Filter | Name shown from |
| ---- | --------- | ------ | --------------- |
| Candidate lookup by alias (`entityByAlias`) | `entity_aliases` | alias box visible | visible name row |
| Visible entities (`entitiesInScope`) | `entity_names` | name row box visible | visible name row |
| `person`, `timeline`, `truthAt`, `predicateVersions` | `facts` | fact box visible | the subject's visible name |
| `neighbors`, `edgesBetween`, `edgesByIds`, `edgeById` | `edges` | edge box visible | the name row of the edge's own box |
| `path` | `edges` per hop | each hop's edge box visible, depth cap 4 | the name row of each hop's box |
| `relationship_timeline` | `edges` | edge box visible | edge's own box |
| `openCommitments`, `ownerCommitments`, `commitmentById` | `commitments` | commitment box visible | owner's name row in the commitment's box |
| `mentions` | `evidence` | evidence box visible | evidence's own box |
| `identity_of` | `entity_names` | box visible | visible boxes only, as slugs |
| Redirect resolution | `entity_redirects` | legacy box visible | not returned if hidden |

Rule for counts: a count is taken over rows that pass the filter. A count never includes a box the reader cannot see.

## Writes

- A write names a box, as today. It attaches to a unified person only through a name row the writer can see. It then adds a name row for its box if none exists.
- When the only match is in a box the writer cannot see, the write creates a new person. Its response does not report the hidden match.
- `merge_entities` is owner-only. It merges any two unified persons, since one row now exists per owner. It moves their name rows, aliases, facts, edges, commitments and evidence, and records a redirect for the removed id.
- `move_sources` moves the source's rows to the target box and moves the name rows whose `origin_source_id` is the source to the target box. It then removes name rows nothing references and deletes persons with no rows left.
- `forget` deletes the source's rows and name rows, then deletes persons with no rows left.

## Migration

Runs once, in one transaction, on the pattern of ADR 0008 (backup, drop, rebuild, restore). Every step is idempotent: a re-run finds the redirects it already wrote and skips them.

1. Copy every table aside and rebuild the new tables.
2. Automatic merges, limited to the owner's confirmed pairs. Each `identity_links` row merges its two entities. The survivor is the lower id. Each merge writes a redirect for the removed entity.
3. Name rows. Every entity row becomes a name row for its own box, with its kind, domain and sensitivity. Aliases move with their box.
4. Review list. Exact matches on normalized name and kind across two or more boxes, and not already merged by step 2, go into `entity_merge_candidates` (both ids, both boxes, both names). Nothing merges from this list until the owner approves a candidate. Pairs that share a name inside one box are not candidates: those were already two people.
5. Alias-only matches (an alias equal to another entity's name in a different box) are listed the same way and never merged automatically.
6. Repoint references to the survivor of step 2 and write their redirects. Facts, edges, commitments and evidence keep their `box_id`.
7. Self-loop edges created by a merge (an edge from a person to the same person) are removed, and each removal is written to `audit` with its box.
8. Drop `identity_links` and the old tables, and rebuild `search_index`.

Homonyms: two people with the same name in different boxes look the same to a name match. They stay separate until the owner approves a candidate, so no migration step merges on a guess.

## Leak analysis

| Risk | What could leak | Mitigation | Test |
| ---- | --------------- | ---------- | ---- |
| Existence through lookup | a candidate for a person who only has rows in a hidden box | candidates come from visible name rows only | two connections, the hidden person does not appear |
| Name from a hidden box | canonical name or kind chosen from a hidden row | the name shown is always from a visible row; kind is per name row | a name that differs between boxes shows the visible one |
| Counts | fact, edge or alias counts that include hidden rows | counts go through the same box predicate | reader A's count equals the count of A's rows only |
| Aliases | an alias that exists only in a hidden box matches a lookup | alias row box is part of the match | alias present only in hidden box is not found |
| Old ids | a redirect reveals a hidden person | redirect resolves only with the legacy box visible | hidden legacy id returns not found, indistinguishable from unknown |
| Path existence | a path through hidden edges | each hop is box-filtered before the walk | path blocked when the only bridge is hidden |
| Identity | `identity_of` names a box the reader cannot see | returns visible boxes only | reader without the second box gets one box |
| Owner lists | migration review and merge candidates reach a connection | owner-only tools; the lists are never in connection responses | non-owner calls fail as they do today |
| Write response | a write reports a hidden match | a write with a hidden match creates a new person and reports only its own box | write in A with a same-name person in B returns no B data |
| Merge and move | a merge or move exposes the other box's name | merge is owner-only; move changes only the rows of the moved source | move to a restricted box hides the name from other connections at once |

## Out of scope

- Automatic alias-only merging.
- Transitive identity beyond the owner's confirmed pairs (already out of scope in ADR 0008).
- Moving a box between owners.
