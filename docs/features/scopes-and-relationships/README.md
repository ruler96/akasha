# Scopes and relationships

**Status:** Built (see [Owner decisions and deviations](#owner-decisions-and-deviations))
**Tier:** 🔴 (changes the isolation boundary inside an owner's Durable Object and adds grant narrowing)
**Owner approval:** decisions below, 2026-12-17
**ADRs:** [0008 — boxes and relationships inside one owner](../../adr/0008-boxes-and-relationships-inside-one-owner.md), builds on [0003](../../adr/0003-jev-flags-never-changes-data-the-floor-only-rises.md), [0004](../../adr/0004-one-durable-object-sqlite-database-per-owner.md), [0007](../../adr/0007-multi-tenancy-as-built-state-placement-and-owner-tools.md)
**Not changing:** the sensitivity floor, the role ceilings, the Jev verifier contract (flags only), owner isolation by Durable Object, and the rule that a client classifies while the server validates.

## Problem

A person's life has several scopes that must not leak into each other: a career, a family, a business partnership, a client engagement under a non-disclosure agreement, a therapy process, the home. Today the only compartment is the pair (domain, sensitivity). The domain list is a fixed enum of eight values, so a new compartment means a schema migration, and two compartments that need to be separate but share a domain (two clients, both under `work`) cannot be told apart.

Relationships are also missing. A fact such as "A is the spouse of B" is stored as free text on the subject entity. `facts.object_entity_id` is always `NULL` at insert, `edges` is never written, and no tool returns connections. Questions like "who is connected to X", "how are X and Y connected" or "since when" cannot be answered.

A third gap: the same real person often belongs to several scopes (a partner appears in family and in business). Today an entity is unique per (name, domain, sensitivity), so the same person becomes unrelated entities with no link, and the owner has no way to say they are one person.

## Goals

1. Owner-defined boxes: named compartments inside the existing domain and sensitivity model, created without a migration.
2. Each stored item (source, entity, fact, edge, commitment) belongs to exactly one box. Nothing is duplicated across boxes.
3. Grants (client connections) can be narrowed to a set of boxes, and boxes can be marked restricted so they are invisible to every connection unless named.
4. Typed, time-bounded relationships between entities inside one box, written through the same proposed/accepted review path as facts.
5. Read tools for neighbors, paths and relationship timelines, scope-checked on every hop.
6. Cross-box identity for one real person, owner-confirmed, without revealing one box's content to a reader who cannot see the other.
7. A migration that changes no existing row's visibility.

## Non-goals

- Replacing domains or sensitivity. They stay as the role ceiling and the floor.
- Sharing one entity row across boxes. Rejected, see Decisions.
- Multi-box sources. A source is one box; the client splits mixed text (as it already does per domain).
- Graph algorithms beyond bounded breadth and depth search.
- Storing binary media. Separate ADR (blob storage) if needed.
- Automatic identity matching across boxes.

## Design

### Vocabulary

| Term | Meaning |
| ---- | ------- |
| Domain | Fixed enum, the life-area axis that roles are allowed (existing). |
| Sensitivity | Fixed enum, the ceiling axis (existing). |
| Box | Owner-defined row in `boxes`: a slug, a display name, one domain, one sensitivity, a `restricted` flag, and an `archived_at`. The unit of isolation for data. |
| Grant box set | The boxes a connection may read, stored with the grant. Null means "every box the role allows". |
| Identity link | Owner-confirmed statement that two entities in different boxes are the same real person. |

A box is a sub-compartment of exactly one (domain, sensitivity) pair. Example boxes, generic: `career-search` (domain `work`, sensitivity `personal`), `client-alpha` (domain `work`, sensitivity `secret`, restricted), `family` (domain `relationships`, sensitivity `intimate`).

Every box has a `slug` unique per owner. Each (domain, sensitivity) pair also gets one default box (`slug` equal to `<domain>-<sensitivity>`, for example `work-personal`, because slugs are unique per owner; flag `restricted = false`), so every row always has an explicit box and no row is ever un-boxed.

### Visibility rule

A box is visible to a grant when all hold:

1. `box.domain` is in the role's domains and `box.sensitivity` is at or below the role's ceiling (existing `POLICY_BY_ROLE`, unchanged).
2. If the grant has a box set, the box is in it (narrowing only).
3. If the box is `restricted`, the box is in the grant's box set (explicit opt-in). Restricted boxes are never visible through a null box set, except to the owner session (rule 3 does not apply to role `owner`, see below).

The owner session (role `owner`, grant box set null) sees every box including restricted ones. A restricted box is a rule for connections, not for the owner.

Boxes never widen a role. A grant cannot name a box whose domain or sensitivity is outside the role's policy; the grant creation rejects it.

### Enforcement

- `scopeCondition` and `scopeClause` (`libs/core/src/graph-queries.ts`) keep the domain and sensitivity predicates and gain `box_id IN (visible box ids)`. The visible set is resolved once when the tool server is built for a grant (`apps/server/src/brain-store.ts`), like the role today, and is fixed for the token lifetime.
- `roleCanSee` becomes `grantCanSee({role, boxSet, box})` and is the check for writes. The box must be visible and the row's domain and sensitivity must equal the box's.
- The owner-only tools keep their current behaviour and add box filters where they already filter by scope.

### Data model changes (Durable Object SQLite)

New:

| Table | Columns |
| ----- | ------- |
| boxes | id, slug (UNIQUE), name, domain (CHECK), sensitivity (CHECK), restricted (0 or 1), created_at, archived_at |
| grant_boxes | grant_id, box_id (PK both). Stored in D1 with the grant record, copied into the Durable Object at tool-server build. Null grant set means no rows and the flag `all_boxes = 1`. |
| identity_links | entity_a_id, entity_b_id, confirmed_at, PK(entity_a_id, entity_b_id), CHECK(entity_a_id < entity_b_id), each side in a different box |

Changed:

| Table | Change |
| ----- | ------ |
| sources, entities, entity_aliases, evidence, facts, edges, commitments, audit, enrichment_queue, search_index | add `box_id` NOT NULL referencing `boxes`. Domain and sensitivity stay and must equal the box's. |
| entities | UNIQUE(name, domain, sensitivity) becomes UNIQUE(name, box_id). Identical behaviour for default boxes. |
| edges | add `relation` as the closed enum (see below), `status` (proposed, accepted, rejected), `evidence_id`, `origin_model`, `valid_from`, `valid_to`, `superseded_by`. UNIQUE(from, to, relation, box_id) and an index on (box_id, from_entity_id) and (box_id, to_entity_id). |
| facts | no change to shape. `object_entity_id` is set when the object resolves to an entity in the same box. |

SQLite cannot add a NOT NULL column with a reference to an existing table without a rebuild, and the existing `CHECK (domain IN (...))` lists require a rebuild whenever a domain is added. Plan the migration as table rebuilds inside one transaction, following the append-only migration list (`apps/server/src/brain-schema.ts`).

Watch the DO SQLite trap: compound SELECT with six or more terms fails with a generic "Storage error". Path and neighbor queries use `UNION` of at most five terms or a recursive CTE with a single term per step.

Relation enum (closed, in `libs/core/src/contract.ts`), each marked symmetric or directed:

| Relation | Direction |
| -------- | --------- |
| `spouse_of`, `partner_of`, `sibling_of`, `friend_of`, `colleague_of`, `co_founder_of` | symmetric |
| `parent_of`, `mentor_of`, `reports_to`, `client_of`, `employee_of`, `shareholder_of`, `member_of`, `part_of`, `works_on` | directed (`from` is the subject) |

Adding a relation is a migration. Symmetric relations are stored once with the lower id first, and readers match both sides.

### Writing relationships

Relationships are facts with two entities, so they follow the existing review path.

1. Intake classification gains `relationships[{from, relation, to, validFrom, confidence}]`. `from` and `to` are names that must match a person or company listed in the same classification, or an existing entity in the same box. Names are resolved inside the box only.
2. Relationships whose endpoint does not resolve are dropped with a divergence entry (`unresolved_endpoint`). The rest of the call succeeds. A relation outside the enum is rejected at schema level.
3. Accepted rows are written as `edges` with `status = proposed`. Only `accepted` edges appear in read tools, the same rule as facts.
4. `review_fact` gains edge review: `review_relationship({edgeId, decision})`, owner-only.
5. `submit_enrichment` may add relationships only between entities already in the queue item's box.
6. Jev: the question builder adds one check, "is this relationship stated in the excerpt?". Its divergence kind is `relationship_not_in_excerpt`. Jev flags only and never edits (ADR 0003).
7. `correct_fact` gains the same correction for an accepted edge: close the old `valid_to` and insert a new accepted row.

Sensitivity still comes from the floor. A relationship between two intimate people is intimate, and the floor applies to the whole call.

### Reading relationships (tools)

| Tool | Input | Output | Scope rule |
| ---- | ----- | ------ | ---------- |
| `list_boxes` | none | visible boxes: slug, name, domain, sensitivity | only visible boxes, no counts |
| `neighbors` | entity identifier or name, optional relation filter, optional `asOf` date, limit | per edge: relation, direction, other entity name, validity dates | edge box visible; both endpoints are in that box by construction |
| `path` | two entity names, max depth (default 3, cap 4) | ordered hops: entity name, relation, direction | undirected walk inside one box at a time; every hop's box visible; the walk never crosses boxes |
| `relationship_timeline` | two entity names | every edge between them, accepted and proposed, with dates | both entities in one visible box |
| `identity_of` | entity name | the same-person entities in other boxes that the reader can see | identity link returned only when both boxes are visible |

Existing `person` returns accepted relationships for its entity as well. `search` and `timeline` do not change.

Reads are wrapped in the existing untrusted envelope and logged in `read_audit`.

The existing `pathsStatement` (`libs/core/src/graph-queries.ts`) is a recursive walk over `edges` that is only used in tests. Reuse it: make it undirected for symmetric relations, add the box filter on every hop, return entity names and relations, and keep its cycle protection. Do not write a second walk.

### Cross-box identity

Decision: one entity per box. A person who appears in two boxes is two entity rows, each with its own facts.

Rejected alternative: one shared entity with box-scoped facts. A shared entity row exposes its name and existence to every reader that can see one box, and it can reveal that a person exists in a restricted box. Its name is a leak.

Identity is a separate, owner-only step:

- `link_identity({entityA, entityB})` (owner-only, both entities must be in different boxes). It writes `identity_links`. It never runs automatically.
- `identity_of` returns the other side only when the reader sees both boxes.
- `merge_entities` keeps its same-box rule.

### Client harness (end clients)

The existing `docs/connect-your-ai.md` gives paste-in blocks for a client project. Extend it instead of adding a new surface:

1. The server instructions tell the client to call `list_boxes` first and to pick a box by slug. The client never invents a box; an unknown slug is a tool error.
2. Each box has an optional `description` (owner text, at most 500 characters) that `list_boxes` returns. It tells the client what belongs there. It is owner-written, not inferred.
3. When the client holds several boxes, one `remember` call per box, one item per call.
4. The reference model for a per-scope memory with typed links and grants is the workspace, project, entity, tier and grant layering used by the ai-memory tool. This design takes the layering ideas (scope, typed links, grant narrowing) and keeps akasha's enum and review rules. This was not checked against the ai-memory code in this pass.

## Migration

Existing data (owner with current production state): no visibility change.

1. Create `boxes` and seed one default box per (domain, sensitivity) pair present in the owner's data (slug `<domain>-<sensitivity>`, `restricted = 0`).
2. Rebuild each row table with `box_id` NOT NULL, backfilled by join on (domain, sensitivity) to the default box. Row counts and content are compared before and after (see tests).
3. `entities` moves to UNIQUE(name, box_id). Same rows, same answers, because the default box is the (domain, sensitivity) pair.
4. `edges` is empty in every current database (never written), so the rebuild copies nothing. Verify the count is zero before dropping the old shape.
5. `facts.object_entity_id` stays NULL for old facts. No automatic backfill from free text in this feature. An optional enrichment job can propose relationships from excerpts later (raw text is not stored, so only excerpts can be replayed).
6. Grants: existing grants get `all_boxes = 1`, so behaviour is unchanged for every current connection.

Migration of a whole external archive (text, notes, local-only files) into a new owner is a separate import plan, not part of this feature; it was built as [ADR 0010](../../adr/0010-import-provenance-and-media-in-r2.md), which supersedes the media and `externalReference` notes below. Its rules, from this design:

- Every item is assigned one box before `remember`. Items with no clear box go to a box with sensitivity `intimate` or `secret` by the floor, never to a public one.
- `occurredAt` is set from the item date when known. The current contract has no override for `ingested_at`, no external identifier and no `created_at`. Add `externalReference` (text, at most 200 characters, unique per box) and `originalDate` to the source row in the same migration, so re-running an import is idempotent.
- Binary media (images, documents, audio, video) cannot be stored: there is no blob binding (`wrangler.toml` has D1, KV, the Durable Object and rate limiters only). Options, for an ADR: (a) keep media in the owner's own storage and store a content hash, a reference and a text description in akasha; (b) add an encrypted object store per owner. Recommend (a) for the first release.
- Facts are imported as proposed. The owner reviews in bulk through `review_fact` in batches; bulk accept is a new owner-only tool with a dry-run count.
- Rate limit is 120 requests per minute per owner. An archive of thousands of items needs a resumable importer that stores its cursor, and access tokens last 15 minutes, so the client refreshes them.
- Secrets in local environment files: import only the variable names, never values.

## Schema and tool changes (summary)

- `libs/core/src/contract.ts`: `RelationKind` enum, `BoxRestriction` (none), relationship types in `Classification`.
- `libs/core/src/policy.ts`: `grantCanSee` with box set; `POLICY_BY_ROLE` unchanged.
- `libs/core/src/graph-schema.ts`, `apps/server/src/brain-schema.ts`: rebuild migrations, new tables, `box_id` in every row table, the CHECK lists unchanged except new domains.
- `libs/core/src/graph-queries.ts`: scope clause with box set; undirected path walk; neighbor query.
- `libs/core/src/graph-writes.ts`: box on every insert; edge writes at accept time; the `object_entity_id` resolution inside the box.
- `libs/core/src/intake-floor.ts`, `verifier.ts`, Jev question builder: relationship question and the `relationship_not_in_excerpt` and `unresolved_endpoint` divergence kinds.
- `apps/server/src/schemas.ts`: `relationships` in the classification schema, `box` slug on `remember` and `submit_enrichment`.
- `apps/server/src/write-tools.ts`: `box` required on `remember`; box rule check before dedup.
- `apps/server/src/read-tools.ts`: `list_boxes`, `neighbors`, `path`, `relationship_timeline`, `identity_of`.
- `apps/server/src/owner-data-tools.ts`, `owner-tools.ts`: `review_relationship`, `link_identity`, `create_box`, `archive_box`, `set_box_restriction`, grant box set on connection creation.
- `libs/core/src/tool.ts`: new `Tool` enum members.
- `docs/connect-your-ai.md`, the server instruction text in `constants.ts`, and the package README files of the touched workspaces.
- An ADR for boxes (0008), and an ADR for blob storage if media is in scope.

## Failure handling

- Unknown box slug on write: tool error, nothing stored.
- Floor raises sensitivity above the box's sensitivity: the write is rejected with a tool error naming the box that would fit. No silent move to another box (the floor only rises, ADR 0003, and a silent move would change visibility).
- Relationship endpoint not found in the box: that relationship dropped with a divergence entry; the rest of the call succeeds.
- Grant box set names a box outside the role policy: grant creation fails.
- Archived box: no new writes; reads still return existing rows to the owner only.
- Box deletion: not supported; archive only, with an audit row (aligned with the "never delete silently" rule used in other stores).

## Owner decisions and deviations

The owner resolved the open questions on 2026-12-17; the build follows them and differs from the design above in the places listed after.

| Question | Decision |
| -------- | -------- |
| Restricted box visible to the owner session? | Yes, by default |
| One entity per box with owner-only identity links? | Yes; `link_identity` is owner-only and `identity_of` returns a link only when the reader sees both boxes |
| Closed relation set or free text? | Closed set (`spouse`, `partner_in_business`, `family`, `friend`, `works_at`, `works_with`, `client_of`, `founded`, `member_of`, `lives_in`, `knows`, `other`) plus an optional short `label`; symmetric or directed per relation |
| Box sensitivity range? | A box has the single domain and sensitivity of its rows |
| Grants with a box set | `serveMcp` takes `allowedBoxes: string[] \| null` and enforces it everywhere; persisted per connection by [ADR 0009](../../adr/0009-per-connection-box-selection-and-passkey-approval-for-restricted-boxes.md) |
| Blob storage | Not in this feature |

Deviations from the design text:

- Visibility is one SQL predicate read live on every call (no precomputed set per token, no `grantCanSee` copy in TypeScript), so restricting a box applies to tokens already issued. `roleCanSee` was removed.
- Grant box sets hold box slugs, not ids; the `grant_boxes` table is not created, since the set lives in the grant that will carry it.
- Relation names follow the owner's list, not the design table. `other` is directed.
- `rename_box` changes the display name only; the slug is permanent. `archive_box` was kept from the design.
- `neighbors`, `path`, `relationship_timeline` and `identity_of` take a required `box` slug, because a name alone can match one entity per box.
- Not built: Jev's `relationship_not_in_excerpt` question, relationships in `submit_enrichment`, `correct_fact` for edges, `facts.object_entity_id` resolution, `externalReference` and `originalDate`, the bulk accept tool. `unresolved_endpoint` is built.
- An edge requires an `evidence` quote and has no `superseded_by` or `evidence_id`; its provenance is the source, the model and the quote.
- The migration copies every graph table aside and rebuilds it instead of rebuilding in place, and seeds all 32 default boxes at once.

## Test strategy summary

Full list in `test-plan.md` (to be written with the plan). Summary:

- Failing tests first: box visibility for each role and grant set; restricted box invisible to a null-set connection; the owner session sees restricted boxes.
- Unit: `grantCanSee` table tests; relation enum symmetry; undirected path walk on a small in-memory graph; scope clause for every role.
- Migration: a fixture database in the pre-change shape, migrated, with row counts, sums and sample query answers identical before and after. Empty `edges` verified.
- Request level: isolation between two owners (existing invariant) and between two boxes of the same owner for a connection with a box set; `neighbors`, `path` and `identity_of` return nothing for an invisible box, the same answer as "missing".
- Intake: relationship with an unknown endpoint is dropped with `unresolved_endpoint`; relationship written as proposed and invisible to `neighbors` until accepted; floor raise rejected with the fitting box named.
- Replay and revocation: a revoked connection cannot read boxes it had.
- Negative: no tool returns a box name or entity name from a box outside the grant set, including in error messages and `read_audit` detail.
