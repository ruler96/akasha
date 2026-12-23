# Unified entities: test plan

Decision: [ADR 0041](../../adr/0041-one-person-across-boxes.md). Spec: [spec.md](spec.md). Plan: [plan.md](plan.md).

Every PR in the plan lists the tests it adds. The store tests follow `libs/core/test/boxes.test.ts` and `boxes-migration.test.ts`. The end-to-end tests follow `apps/server/test/boxes.test.ts` and `relationships.test.ts`. Automated tests are mandatory for every PR.

## Store tests (`libs/core/test`, `libs/store-sqlite`)

Visibility matrix on name rows. Connections with box sets {A}, {B}, {A, B}, {A} with restricted B, and the owner. For each, check:

- candidate lookup by alias returns the person only when a visible name row exists;
- the name shown is the visible row's name, including when the two boxes name the person differently;
- kind comes from the visible row, so a person and an organization with one name in two boxes stay distinct;
- counts (facts, edges, aliases) equal the count of visible rows only.

Migration on a seeded two-box database:

- two entities with one name in boxes A and B, both confirmed in `identity_links`, become one person, with a redirect for the removed id;
- the same two entities without the link become a candidate, and stay two rows;
- two different people with one name in one box stay two rows and are not candidates;
- an alias that names another entity in the other box is listed, not merged;
- every fact, edge, commitment and evidence row keeps its box id after the migration;
- running the migration a second time changes nothing (rows, redirects and candidates all equal);
- a failure partway rolls back everything.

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

- Maria has facts in box A (connection 1 sees A) and box B (connection 2 sees B). Connection 1 sees only A facts and edges, and no count or name from B. Connection 2 is the reverse. The owner sees both.
- `neighbors` and `path` for Maria return edges from each connection's own boxes only, with names from those boxes.
- `identity_of` for connection 1 returns box A and does not return box B.
- A restricted box B is hidden from connection 1 even when the owner has a name row there.
- `merge_entities` by a non-owner is refused, the same response as an unknown tool; by the owner, it merges across boxes, and connection 1 then sees the merged person with its A rows only.
- `move_sources` from A to restricted B makes the moved name invisible to connection 1 at once.
- `remember` from connection 1 naming "Maria" does not report B, and creates or attaches as the rule says.
- Old entity ids from before the migration: connection 1 resolves the ids it could see, and gets not found for the others.

## Contract checks

- The MCP tool names and argument shapes do not change. A client written against the current tools still parses responses: the fields it reads keep their names and types.
- Tool descriptions in `apps/server` mention that a person is one entry across boxes, and that names come from the boxes the caller sees.

## Manual check

After PR 2 on a copy of the owner's data (never on live data in this document), run the migration report and read the candidate list with the owner before any approval.
