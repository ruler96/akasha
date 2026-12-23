# Unified entities: one person across boxes

Status: proposed. Decision: [ADR 0041](../../adr/0041-one-person-across-boxes.md). Owner decision 2026-12-23: "one person only in the graph, respecting the boxes."

## Problem

The same person is stored once per box. Ana is entity 1 in box A and entity 2 in box B, so `person`, `neighbors` and `path` return her split in two, and `identity_of` has to reconnect them through a link the owner confirmed.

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

The entity key is case-sensitive: "Carlos Lima" and "carlos lima" can both exist in one box. Writes attach to the entity of their own box by name (`ENTITY_BY_LOCATOR_SQL`). `merge_entities` refuses entities in different boxes. `move_sources` copies the entities a source references into the target box and repoints them. `forget` deletes the source's rows, then the entities nothing references.

Reads filter by box with `rowScopeClauseSql` (`libs/store-sqlite/src/box-scope-sql.ts`). Two reads take names from the entity row itself, so a name from a box the reader cannot see can surface: edge `fromName` and `toName` (`EDGE_COLUMNS`), and `owner` in the open and owner commitment reads.

## Target model

- `entities(id, created_at)`: one row per person or organization per owner, `AUTOINCREMENT` so ids are never reused. No box, domain, sensitivity or name.
- `entity_names(entity_id, box_id, name, normalized_name, kind, domain, sensitivity, origin_source_id, created_at)`: the name and kind of the entity in each box. Unique on (entity_id, box_id, normalized_name).
- `entity_aliases`: primary key (normalized_alias, entity_id, box_id).
- `edges`: unique key (from, to, relation, valid_from, box_id).
- `entity_redirects(legacy_entity_id, legacy_box_id, entity_id, merge_origin, review_state, migration_run)`: maps ids from before the migration, and records how each merge was made. `merge_origin` is `identity_confirmed`, `exact_full_name` or `owner_approved`; `review_state` is `merged_automatically_not_reviewed`, `reviewed_by_owner` or `not_applicable`. Neither is ever null.
- `entity_merge_candidates(id, entity_a_id, box_a_id, entity_b_id, box_b_id, reason, status)`: the review list. `reason` is `single_token_name`, `alias_only`, `organization` or `ambiguous`; `status` is `pending`, `approved` or `rejected`.
- `merged_edge_archive(id, legacy_edge, merge_id)`: self-loop edges removed by a merge, kept whole so `unmerge` can restore them.
- `identity_links`: dropped after the migration.

Uniqueness uses the normalized name everywhere in the new model: `entity_names` is unique on (entity_id, box_id, normalized_name), and the migration's one-entity-per-box check groups by normalized name, so a case variant in one box is one group, never two people.

Invariant: every reference from box B to an entity has a name row for (entity, B). A reader sees an entity through a name row in a box the reader can see, and never through anything else.

Display name shown to a reader: see "Reads and the box filter".

## Reads and the box filter

Every read takes the grant's `BoxScope` and applies the same predicate, `boxScopeConditionSql`, to the row that carries the data. A name shown always comes from the row of the box it is shown with.

| Read | Rows read | Filter | Name shown from |
| ---- | --------- | ------ | --------------- |
| Candidate lookup by alias (`entityByAlias`) | `entity_aliases` | alias box visible | visible name row |
| Visible entities (`entitiesInScope`) | `entity_names` | name row box visible | display name (below) |
| `person`, `timeline`, `truthAt`, `predicateVersions` | `facts` | fact box visible | the subject's display name |
| `neighbors`, `edgesBetween`, `edgesByIds`, `edgeById` | `edges` | edge box visible | the name row of the edge's own box |
| `path` | `edges` per hop | each hop's edge box visible, depth cap 4 | the name row of each hop's box |
| `relationship_timeline` | `edges` | edge box visible | edge's own box |
| `openCommitments`, `ownerCommitments`, `commitmentById` | `commitments` | commitment box visible | owner's name row in the commitment's box |
| `mentions` | `evidence` | evidence box visible | evidence's own box |
| `identity_of` | `entity_names` | box visible | visible boxes only, as slugs |
| `brief` and `status` pending counts | `entity_redirects` | owner role only | count, never shown to other roles |
| Redirect resolution | `entity_redirects` | legacy box visible | not returned if hidden |

Display name: among the visible name rows of the entity, the row whose box has the most mentions (evidence rows of the entity in that box), ties to the oldest name row (`created_at`). Only visible rows are counted.

Rule for counts: a count is taken over rows that pass the filter. A count never includes a box the reader cannot see.

## Writes

- A write names a box, as today. It attaches to a unified person only through a name row the writer can see. It then adds a name row for its box if none exists.
- When the only match is in a box the writer cannot see, the write creates a new person. Its response does not report the hidden match.
- `merge_entities` is owner-only. It merges any two unified persons, since one row now exists per owner. It moves their name rows, aliases, facts, edges, commitments and evidence, and records a redirect with `merge_origin = owner_approved`.
- `unmerge` is owner-only and applies to a migration redirect (`identity_confirmed` or `exact_full_name`). It recreates the legacy entity with its legacy id, moves back the name row, aliases, facts, commitments and evidence of the legacy box, and restores archived edges. It is refused when a later merge or a write has taken a row of that box to another person, so no row is moved by guess.
- Review tools (owner only): list `entity_merge_candidates` and the migration's automatic merges with `review_state = merged_automatically_not_reviewed`. Approve or reject one by one, by person, or for all candidates of one kind (`person` or organization). An approval sets `review_state` or `status`; it does not change a row.
- `move_sources` moves the source's rows to the target box and moves the name rows whose `origin_source_id` is the source to the target box. It then removes name rows nothing references and deletes persons with no rows left.
- `forget` deletes the source's rows and name rows, then deletes persons with no rows left.

## Kind

Today every entity is written as `person`: `createEntityStatements` sets it, and `EntityRequest` has no kind. A company can't be stored as one, and `works_at` and `client_of` edges point at organizations.

Rule:

- `EntityRequest` gains a `kind` (`EntityKind`), set by the proposal. A request without a kind is rejected; there is no default.
- The target of `works_at`, `client_of`, `founded` and `member_of` is an organization. When the proposal says person for that target, the write keeps the proposal's kind and records a divergence for the owner to decide; the relation never changes a kind silently.
- Kind is per name row. A company and a person with one name in two boxes stay two rows.
- The migration does not change kinds. Existing organization targets are a question for the owner's review, not an automatic change.

Red test (store, before the code): a write with `works_at` to a new organization target stores that target with kind `company`. It fails today, because every target is stored as `person`.

## Migration

Runs once, in one transaction, on the pattern of ADR 0008 (backup, drop, rebuild, restore). The new `entities` table uses `AUTOINCREMENT`, and its sequence starts above the largest legacy id, so a legacy id is never reused. Every step is idempotent: a re-run finds the redirects it already wrote and skips them.

1. Copy every table aside and rebuild the new tables.
2. Identity merges. Each `identity_links` row merges its two entities, with the lower id as survivor. Redirect: `merge_origin = identity_confirmed`, `review_state = not_applicable`.
3. Exact full name merges. Among entities not merged in step 2, group the person-kind entities by normalized canonical name (case and accents removed, whitespace collapsed). The grouping and the one-entity-per-box check both use the normalized name, never the stored `canonical_name`, whose key is case-sensitive. A group merges when it has at least two tokens, spans at least two boxes, and no box holds two entities of the group. Redirect: `merge_origin = exact_full_name`, `review_state = merged_automatically_not_reviewed`.
4. Review list. Everything else goes to `entity_merge_candidates` with a `reason`: `single_token_name`, `alias_only`, `organization`, or `ambiguous` (a group that breaks the rule in step 3). Nothing in this list merges until the owner approves it.
5. Name rows. Each entity row becomes a name row for its own box with `created_at`, kind, domain and sensitivity. Aliases move with their box.
6. Repoint references to the survivor and write their redirects. Facts, edges, commitments and evidence keep their `box_id`.
7. Self-loop edges created by a merge are moved to `merged_edge_archive` (whole row, legacy id, merge id), not deleted, and each move is written to `audit` with its box. `unmerge` restores them.
8. Drop `identity_links` and the old tables, and rebuild `search_index`.

Reversal: `unmerge` of a redirect from step 2 or 3 reverses steps 5 to 7 for that person's box. Re-running `unmerge` on an undone merge changes nothing.

## Leak analysis

| Risk | What could leak | Mitigation | Test |
| ---- | --------------- | ---------- | ---- |
| Existence through lookup | a candidate for a person who only has rows in a hidden box | candidates come from visible name rows only | two connections, the hidden person does not appear |
| Name from a hidden box | canonical name or kind chosen from a hidden row | display name counts and picks visible rows only; kind is per name row | a name that differs between boxes shows the visible one, and a hidden box with more mentions does not change it |
| Counts | fact, edge or alias counts that include hidden rows | counts go through the same box predicate | reader A's count equals the count of A's rows only |
| Aliases | an alias that exists only in a hidden box matches a lookup | alias row box is part of the match | alias present only in hidden box is not found |
| Old ids | a redirect reveals a hidden person | redirect resolves only with the legacy box visible | hidden legacy id returns not found, indistinguishable from unknown |
| Path existence | a path through hidden edges | each hop is box-filtered before the walk | path blocked when the only bridge is hidden |
| Identity | `identity_of` names a box the reader cannot see | returns visible boxes only | reader without the second box gets one box |
| Owner lists and counts | review list, merged-automatically count and unmerge results reach a connection | owner-only tools and counts in `brief` and `status` | non-owner calls fail as they do today, and their `brief` has no count |
| Automatic merge | a merge of two people with one name that are not the same person | exact full name only, two tokens, no box with two of the name; reversible by `unmerge` | the same name in one box stays two rows |
| Unmerge | rows of a box moved to a person who should not see them | unmerge moves only the legacy box's rows and refuses when a later change took them | refused after a later merge touches the person |
| Write response | a write reports a hidden match | a write with a hidden match creates a new person and reports only its own box | write in A with a same-name person in B returns no B data |
| Merge and move | a merge or move exposes the other box's name | merge is owner-only; move changes only the rows of the moved source | move to a restricted box hides the name from other connections at once |

## Out of scope

- Automatic alias-only merging.
- Transitive identity beyond the owner's confirmed pairs (already out of scope in ADR 0008).
- Moving a box between owners.
