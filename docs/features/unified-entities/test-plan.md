# Unified entities: test plan

Decision: [ADR 0041](../../adr/0041-one-person-across-boxes.md). Spec: [spec.md](spec.md). Plan: [plan.md](plan.md).

Every PR in the plan lists the tests it adds. The store tests follow `libs/core/test/boxes.test.ts` and `boxes-migration.test.ts`. The end-to-end tests follow `apps/server/test/boxes.test.ts` and `relationships.test.ts`. Automated tests are mandatory for every PR.

## Store tests (`libs/core/test`, `libs/store-sqlite`)

Visibility matrix on name rows. Connections with box sets {A}, {B}, {A, B}, {A} with restricted B, and the owner. For each, check:

- candidate lookup by alias returns the person only when a visible name row exists;
- the display name is the visible row's name, including when the two boxes name the person differently;
- the display name is the most-mentioned visible box, and ties go to the oldest name row; a hidden box with more mentions does not change it;
- kind comes from the visible row, so a person and an organization with one name in two boxes stay distinct;
- counts (facts, edges, aliases) equal the count of visible rows only.

Migration on a seeded two-box database:

- two entities confirmed in `identity_links` become one person, `merge_origin = identity_confirmed`, `review_state = not_applicable`;
- two person entities with the same two-token name in boxes A and B become one person, `merge_origin = exact_full_name`, `review_state = merged_automatically_not_reviewed`;
- a one-token name ("João") in two boxes is not merged and is on the review list as `single_token_name`;
- two companies with one name in two boxes are on the review list as `organization`, not merged;
- an alias that names another entity in the other box is on the review list as `alias_only`;
- two entities with one name in one box stay two rows and are not merged;
- a case variant in one box ("Carlos Lima" and "carlos lima") is one normalized group on the review list, never two people, and never merged;
- a same-name group where one box holds two entities is on the review list as `ambiguous`;
- accents and case do not stop an exact match (`João Silva` and `joao silva`);
- every fact, edge, commitment and evidence row keeps its box id after the migration;
- running the migration a second time changes nothing (rows, redirects, candidates and the merge archive all equal);
- a failure partway rolls back everything.

Unmerge:

- unmerging an automatic exact name merge restores the legacy entity with its legacy id, its name row, its aliases, and every fact, commitment, evidence and edge of its box, equal to the snapshot taken before the migration;
- archived self-loop edges come back;
- unmerge is refused after a later merge touches the same person, and the rows are unchanged;
- unmerging twice changes nothing the second time;
- a new entity after the migration never takes a legacy id (`AUTOINCREMENT` seeded above the largest legacy id).

Review and display:

- approve one candidate, approve by person, and approve all of one kind change only the chosen candidates;
- a non-owner cannot list or approve candidates, and `brief` shows no merged-automatically count to a non-owner;
- the owner's `brief` and `status` count equals the number of automatic merges not yet reviewed.

Kind (red first, PR 4b):

- a `works_at` write to a new organization stores the target with kind `company`;
- a `client_of` write to a new organization stores the target with kind `company`;
- a proposal that says person for a `works_at` target keeps person and records a divergence;
- a request without a kind is rejected;
- a company and a person with one name in two boxes are two rows with their own kinds.

Edges and aliases:

- the same relation with the same valid_from in boxes A and B is kept as two edges;
- the same alias text for one person in two boxes is kept as two alias rows.

Redirects:

- a legacy id resolves for a reader who sees the legacy box;
- the same id returns not found for a reader who does not see it, the same answer as an unknown id.

Paths:

- a path whose only bridge is in a hidden box is not found;
- depth is counted over visible hops only.

Writes:

- a write in A attaches to a person whose visible name is in A and adds an A name row;
- a write in A with a same-name person known only in B creates a new person and returns nothing about B;
- writes never change `box_id` of an existing row.

Move and forget:

- moving a source to a restricted box hides its name rows from connections that cannot see that box, at once;
- forgetting a source removes its name rows and deletes a person only when no row remains.

## End-to-end tests (`apps/server/test`, two connections)

Two connections with different boxes against one owner's database. Each test runs both connections and checks what each one sees.

- Ana has facts in box A (connection 1 sees A) and box B (connection 2 sees B). Connection 1 sees only A facts and edges, and no count or name from B. Connection 2 is the reverse. The owner sees both.
- `neighbors` and `path` for Ana return edges from each connection's own boxes only, with names from those boxes.
- `identity_of` for connection 1 returns box A and does not return box B.
- A restricted box B is hidden from connection 1 even when the owner has a name row there.
- `merge_entities` and `unmerge` by a non-owner are refused, the same response as an unknown tool; by the owner, `merge_entities` merges across boxes, and connection 1 then sees the merged person with its A rows only.
- `move_sources` from A to restricted B makes the moved name invisible to connection 1 at once.
- `remember` from connection 1 naming "Ana" does not report B, and creates or attaches as the rule says.
- Old entity ids from before the migration: connection 1 resolves the ids it could see, and gets not found for the others.
- After the migration, the owner's `brief` shows the count of automatic merges waiting for review, and connection 1's `brief` shows no count.

## Contract checks

- The MCP tool names and argument shapes do not change. A client written against the current tools still parses responses: the fields it reads keep their names and types.
- Tool descriptions in `apps/server` mention that a person is one entry across boxes, and that names come from the boxes the caller sees.

## Manual check

After PR 2 on a copy of the owner's data (never on live data in this document), run the migration report and read the candidate list with the owner before any approval.
