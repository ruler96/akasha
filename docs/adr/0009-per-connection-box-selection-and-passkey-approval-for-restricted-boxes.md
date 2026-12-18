# 0009. Per-connection box selection, and a passkey to widen it to a restricted box

- Status: Accepted; amended by [ADR 0028](0028-hybrid-enrichment-imports-queue-and-reads-hint-the-client.md) for the owner's `all` answer and the protocol text
- Date: 2026-12-17
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [ADR 0008](0008-boxes-and-relationships-inside-one-owner.md), [ADR 0007](0007-multi-tenancy-as-built-state-placement-and-owner-tools.md), [the scopes and relationships design](../features/scopes-and-relationships/spec.md)

## Context

[ADR 0008](0008-boxes-and-relationships-inside-one-owner.md) made `serveMcp` enforce a grant box set but left it `null` until it was persisted. Without it every connection reaches every non-restricted box its role allows, and the owner has no moment to say "this app reads my career but not the client engagement". The person asked for that moment to be part of connecting: the agent asks once, the answer is remembered per connection, and it can be changed later by a command or in plain words. The agent that asks is the same agent a prompt injection can steer, so the answer to "may it reach a restricted box" cannot be the agent's alone.

## Decision

- **Where it lives.** Table `connection_boxes` in the D1 directory (migration `0002_connection_boxes.sql`; `0001` is applied in production and never edited): `grant_id` (primary key), `owner_id`, `mode` (`all` | `selected`), `boxes` (JSON array of slugs), `answered_at`, `updated_at`. No row means unanswered. It lives beside the OAuth grant and not in the owner's object because it is a property of the connection, revoked with it.
- **Effective set.** `brain-routing.ts` reads the row on every call and passes `allowedBoxes`: unanswered and `all` give `null`, `selected` gives the slug list. For the owner role `null` includes restricted boxes (the owner's own session sees them, ADR 0008); for every other role `null` is every non-restricted box the role allows, and a restricted box needs an explicit approved selection.
- **A selected owner connection is not an owner connection.** When the owner role holds a `selected` selection, every account-wide or id-addressed owner tool (`export_records`, `import_sources`, `restore_records`, `accept_facts`, `merge_entities`, `link_identity`, `forget`, `correct_fact`, `review_fact`, `review_relationship`, the box tools, the connection and passkey tools) answers `This connection is limited to some boxes; use an unrestricted owner connection for account-wide tools`, and `/mcp/media/<sha256>` answers 403 with the same text. Reads, writes and `set_connection_boxes` keep working inside the selection. The tools are still registered, so the refusal is explicit instead of a missing tool. A change applies on the next call; a token keeps its grant id across refreshes, so the answer survives them.
- **Hint.** While unanswered, every tool result carries a second content item `connection_setup_needed: true`. `connection_setup` and `set_connection_boxes` are registered before the hint is installed and never carry it.
- **Tools, every role.** `connection_setup` returns the state, the boxes to choose from (visible, non-restricted for non-owners), the current selection and how to change it. `set_connection_boxes({ mode, boxes? })` stores the selection at once when every named box exists, is non-restricted and is reachable by the role. Any other name (a restricted box, a box the role cannot reach, a slug that matches nothing) that is not already in the stored selection stores nothing and returns the same answer, `${PUBLIC_ORIGIN}/connection/approve/<id>` with the slugs the caller sent, so the answer cannot tell an agent which slugs exist. The owner role is exempt: it reaches restricted boxes already, so naming them widens nothing, and an unknown slug answers `Box not found`.
- **Approval.** Table `box_approvals` (random 256-bit id, grant, owner, mode, boxes, 15 minutes, `consumed`). The page `/connection/approve/<id>` shows the app name (self-declared), the role and only the slugs the caller sent: no box name, domain or sensitivity, so the page is no oracle either. At approval time the slugs that do not exist or that the role cannot reach are dropped and only the valid ones are stored; when none remain nothing is stored and the answer is the same as for a stored selection, so a box created later under a slug that matched nothing is never granted silently. It completes only when a passkey of the same owner signs a challenge bound to the approval id (`ChallengeKind.Approval`, the existing single-use challenge table), over the same checks as `/authorize`: CSP nonce, same-origin POST, `AUTHORIZE_LIMITER`, bounded body, user verification, counter. The selection is written and the approval consumed in one D1 batch that only the first presentation of an open approval can complete, and the connection must still exist. An unknown, expired, consumed, revoked or wrongly signed approval gets the same answer. The agent never receives anything but the link.
- **Protocol text.** One constant, `CONNECTION_BOX_PROTOCOL` in `libs/core`, feeds the MCP `instructions` and is reused by the client harness: on the first call of a session call `connection_setup`; if unanswered ask once with three options (no restrictions, only some boxes, everything except some boxes), then call `set_connection_boxes`; never ask again once answered; a later request to change access in natural language calls the same tool.
- **Lifecycle.** `list_connections` shows each grant's state and boxes. Revoking a connection, revoking a passkey (which revokes every grant) and reuse of a refresh token delete the grant's `connection_boxes` and `box_approvals` rows through one function (`revokeGrantWithBoxes`).
- **Capability.** The tools reach the directory only through a `ConnectionCapability` fixed to the owner and grant of the verified token, like `AccountCapability`. Its `select` is one call: a capability stub is used once per tool call.

## Alternatives considered

| Option | Pros | Cons | Why not |
| ------ | ---- | ---- | ------- |
| Selection stored inside the owner's object | no second store | the row outlives the grant, revocation needs a cross-store cleanup the object cannot start | the grant is the lifetime |
| Any selection takes effect at once | one tool call | a prompt-injected agent grants itself the therapy or non-disclosure boxes the owner restricted | the restriction would bind only honest agents |
| Every change needs the passkey | simplest rule | narrowing and non-restricted choices would cost a ceremony each, and the question is asked on every new connection | friction where nothing sensitive is exposed |
| Approval inside the MCP session (elicitation) | no link | the client, not the owner, renders and answers it | the answer must come from the owner's passkey on this origin |
| Approval by the owner role tool | no page | the owner role is itself a connection an agent can drive | same weakness |

## Consequences

- A connection that never answers keeps today's behaviour, plus the hint on every result.
- Widening to a restricted box always interrupts the person with a link; narrowing never does.
- An unknown slug, an unreachable one and a restricted one all answer with an approval link, and the approval page shows only the slugs sent, so an agent learns nothing about which boxes exist; the owner sees which slugs are asked and the approval keeps only those that exist at that moment.
- A selected owner connection cannot run account-wide tools; the owner uses an unrestricted owner connection for them, and the owner's own unanswered or `all` session still sees restricted boxes.
- A box restricted after a selection named it stays reachable for that connection, because naming it is the grant that ADR 0008 describes; the owner narrows it by changing the selection or revoking the connection.
- Approvals are looked up by id only; their row is deleted when consumed, expired (at the next request for one) or revoked.

## Evidence

- `apps/server/test/owner-selection.test.ts`: a selected owner connection refuses every owner tool and the media routes, an unrestricted one keeps them. `apps/server/test/connection-boxes.test.ts`: the hint appears and disappears; `all` and `selected` on reads and writes; a non-restricted selection applies at once; a restricted one changes nothing until approved; the approval is accepted once for the right owner and refused for another owner, an expired, consumed, replayed, revoked or cross-origin approval, a challenge of another approval and an unverified assertion; revocation deletes the rows; the instructions are in `initialize`. Pointing `brain-routing.ts` back at `allowedBoxes: null` fails four of them.
- `libs/core/src/connection-boxes.test.ts`.

## Revisit when

- An owner needs to set another connection's boxes from the owner role.
- A box selection must apply to new connections of the same app by default.
- A client supports a trusted way to show the approval inside its own interface.

## Amendment 2026-12-17: an owner widening a stored selection needs the passkey

A selected owner connection could call `set_connection_boxes({ mode: 'all' })` and regain every owner tool without a passkey, because the owner role was exempt from the approval rule and `set_connection_boxes` is registered before the limited-owner refusal. The restriction bound only honest agents.

- For the owner role, any widening of a stored selection goes through the same neutral approval link as a restricted box: mode `all` over a stored `selected`, or a `selected` list that adds a slug the stored selection does not hold. The answer is `approval_required` with the added slugs (none for mode `all`), nothing is stored and the page shows only what was sent. Narrowing, and any first answer of an unanswered connection, still applies at once; a stored `all` has nothing to widen.
- Other roles keep their rules: non-restricted additions apply at once, restricted or unreachable ones need approval.
- The rule lives in `ConnectionCapability.select`, so no tool can store a widening by another path. The approval completes through the unchanged passkey ceremony of the owner.
- Evidence: `apps/server/test/owner-selection.test.ts` (a selected owner asks for `all`, `export_records` stays refused until the approval is signed with the owner's passkey, then works; adding an unselected box needs approval; narrowing is immediate).

## Amendment 2026-12-17: the approval says what the owner role grants, and a selected owner discovers nothing hidden

- The approval page for mode `all` names the role's reach: for the owner role it reads "Every box, including restricted boxes, and the account-wide owner tools (export, import, connections, passkeys)", for every other role "Every non-restricted box this role allows". Approving `all` as owner ends the limited-owner refusals, so the page must say so.
- A selected owner connection no longer learns which restricted or archived boxes exist. `connection_setup` lists only unrestricted, unarchived boxes plus the ones already in its selection, and `set_connection_boxes` treats a restricted or archived slug outside the selection exactly like a slug that matches nothing: the same neutral `approval_required` answer, not `Box not found`. An owner connection with no selection or with `all` still sees everything and still gets `Box not found` for an unknown slug.
- The rule lives in `ConnectionCapability.select` (`isDiscoverableBox`), the one call that also reads the stored selection.
- Evidence: `apps/server/test/owner-selection.test.ts`, `apps/server/test/connection-approval-text.test.ts`.
