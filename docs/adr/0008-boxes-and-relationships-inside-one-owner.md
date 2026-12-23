# 0008. Boxes and relationships inside one owner, and append-only schema migrations

- Status: Accepted; the one-entity-per-box and identity bullets are amended by [ADR 0041](0041-one-person-across-boxes.md)
- Date: 2026-12-17
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [the scopes and relationships design](../features/scopes-and-relationships/spec.md), [ADR 0003](0003-jev-flags-never-changes-data-the-floor-only-rises.md), [ADR 0004](0004-one-durable-object-sqlite-database-per-owner.md), [ADR 0007](0007-multi-tenancy-as-built-state-placement-and-owner-tools.md); a test run of the table rebuild under the Workers Vitest pool (Durable Object SQLite with foreign keys and FTS5)

## Context

Inside one owner's Durable Object the only compartment was the pair (domain, sensitivity). Two scopes that share a pair (two clients under `work`) could not be told apart, a new life area needed a migration, and nothing could say that one connection reads a career but not a client engagement under a non-disclosure agreement. Relationships between people were free text, `edges` was never written, and the same real person in two scopes was two unrelated entities. Production has no owner yet, but from now on schemas migrate instead of being edited in place.

## Decision

- **Box.** A row in `boxes`: unique `slug`, `name`, optional `description`, one `domain`, one `sensitivity`, `restricted`, `archived_at`. Every row of sources, entities, aliases, evidence, facts, edges, commitments, the queue, the audit and the full-text index carries `box_id`; a composite foreign key `(box_id, domain, sensitivity)` makes the row's domain and sensitivity equal the box's, so a row is in exactly one box. One default box `<domain>-<sensitivity>` exists for every pair (32), unrestricted. Boxes are never deleted: they are archived.
- **Visibility.** A box is visible to a grant when the role allows its domain and sensitivity, and the grant box set is null or names the box, and the box is not restricted or the grant names it or the role is `owner`. A box never widens a role. Archived boxes are visible to the owner only. The rule lives in one SQL predicate (`boxVisibility` in `libs/core/src/boxes.ts`) used by every scoped query (search, timeline, person, open commitments, enrichment, relationships, identity, full-text); there is no second copy in TypeScript. The predicate reads the `boxes` table on every call, so restricting a box takes effect on the next call of every connection, including tokens issued before. The design said the visible set is resolved once per tool server; this record chooses the live read because a stale set would keep a newly restricted box readable until the token expires.
- **Grant box set.** `serveMcp` receives `allowedBoxes: string[] | null` (box slugs; slugs never change) in the grant and enforces it everywhere. Persisting it per connection is [ADR 0009](0009-per-connection-box-selection-and-passkey-approval-for-restricted-boxes.md).
- **One entity per box.** `entities` is unique per (canonical name, box). A person in two boxes is two rows with their own facts. A write attaches only to an entity of its own box; reads with no box resolve to the highest sensitivity the reader sees (unchanged). The tools that follow edges take the box slug, so an answer never mixes boxes.
- **Identity.** `identity_links` holds owner-confirmed same-person pairs between two entities of different boxes (lower id first). `link_identity` is owner-only. `identity_of` returns the other side only when the reader sees both boxes; the query checks the box of each entity. `merge_entities` keeps its same-box rule and moves the links of the removed entity.
- **Relationships.** `edges` holds `relation` from the closed set `spouse`, `partner_in_business`, `family`, `friend`, `works_at`, `works_with`, `client_of`, `founded`, `member_of`, `lives_in`, `knows`, `other`, plus an optional free-text `label`; `valid_from` and `valid_to`; `confidence`, `origin_model`, the source and a required `evidence` quote; and a `status` that follows facts (`proposed`, `accepted`, `rejected`). Symmetric relations (`spouse`, `partner_in_business`, `family`, `friend`, `works_with`, `knows`) are stored once with the lower entity id first and read from both sides; the others are directed and `other` is directed. Both endpoints are in the box of the edge, by construction. Adding a relation is a migration. `remember` accepts `relationships` proposals; an endpoint must be a person listed in the same classification or an existing entity of the same box, otherwise that relationship is dropped and the source records the `unresolved_endpoint` divergence. Only accepted relationships are read by `neighbors`, `path` and `person`; `relationship_timeline` also shows proposed ones. Only the owner reviews them (`review_relationship`).
- **Tools.** Read, for every role: `list_boxes` (visible boxes only), `neighbors`, `path` (the existing recursive walk, now undirected, box-bound on every hop, with a depth cap of 4), `relationship_timeline`, `identity_of`. `remember` requires `box` and the floor may not raise the sensitivity above the box: the call is rejected naming a visible box that fits, never moved silently. Owner only: `create_box`, `rename_box` (display name; the slug is permanent), `set_box_restriction`, `archive_box`, `review_relationship`, `link_identity`. A box the reader cannot see answers `Box not found`, exactly like a slug that does not exist.
- **Migrations.** The Durable Object keeps a `schema_version` table and applies the append-only list `SCHEMA_MIGRATIONS` on wake, inside one transaction. Version 3 creates `boxes` and the default boxes, copies every graph table aside, drops and recreates them with `box_id`, copies the rows back into the default box of their pair, and rebuilds the full-text index. Nothing needs `PRAGMA`: children are dropped before parents and rebuilt parents first. No row changes visibility. `edges` was never written in any database, and the migration does not copy it. From now on a schema change is a new list entry, never an edit of an applied one. D1 (the directory) is not touched.

## Alternatives considered

| Option | Pros | Cons | Why not |
| ------ | ---- | ---- | ------- |
| One shared entity row, facts scoped by box | one person, one node | the row's name and existence show to every reader of any of its boxes, even a restricted one | the name is itself a leak |
| Grant box set resolved once per token | one query per session | a box restricted after the token was issued stays readable until it expires | privacy wins over a query |
| Free-text relations with a review queue | no migration to add a relation | no stable vocabulary for queries, symmetric or directed cannot be stated | a closed set plus a free-text `label` keeps both |
| `ALTER TABLE ADD COLUMN box_id` with triggers | no table rebuild | the old unique constraints on entities and sources cannot be changed, so two boxes of one pair could not hold the same name | the rebuild is needed anyway |
| Visibility check in TypeScript and in SQL | friendlier writes | two copies of a rule that guards intimate data | one SQL predicate is the only copy |

## Consequences

- A client must list the boxes before writing and pick one; a floor raise above the box is an error to resolve, not a silent move.
- Entities that appear in several boxes are separate rows until the owner links them; links are direct pairs, not transitive.
- Archived boxes keep their rows, hidden from everyone but the owner.
- The `remember` response can carry `unresolved_endpoint` in `divergences`.
- A migration for blob storage is a separate step.

## Evidence

- `libs/core/test/boxes.test.ts`: the visibility matrix (role, restricted, archived, grant set), entity-per-box isolation, restriction taking effect at once.
- `libs/core/test/relationships.test.ts`, `boxes-migration.test.ts`; `apps/server/test/boxes.test.ts`, `relationships.test.ts`, `brain-schema.test.ts` (a version 2 brain with data migrated inside a Durable Object, visibility and counts unchanged).

## Revisit when

- A relation is needed that is not in the closed set.
- Identity links must be transitive.
- Blob storage lands.
