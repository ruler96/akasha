# 0004. One Durable Object SQLite database per owner behind a D1 directory

- Status: Accepted; amended by [0007](0007-multi-tenancy-as-built-challenges-in-kv-and-reenroll-by-invite.md)
- Date: 2026-12-16
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: todz ADR on one store per project; the PoC's single D1 graph

## Context

akasha holds intimate data for many owners. The top invariant is that one owner can never read or write another's memory, even through a bug in a query. The PoC used one D1 database with an owner-less graph, which is isolated only by every query remembering a `WHERE`.

## Decision

Each owner has their own Durable Object, backed by its own SQLite database (the `Brain`); the graph of entities, facts, dates and commitments lives only there. A D1 directory holds what must be looked up before an owner is known: accounts, passkey credentials, invites, OAuth clients and grants, and the owner id they point at.

Only the routing module turns an owner id into a Durable Object stub. Every other module receives a stub or a `Brain` interface, never an id it could use to pick another owner. Tests drive owner A against owner B's ids on every read and write path.

## Alternatives considered

| Option                                  | Pros                                                                                        | Cons                                              | Why not                         |
| --------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------- | ------------------------------- |
| DO per owner plus D1 directory (chosen) | physical isolation; a query cannot cross owners; per-owner export and delete are one object | no cross-owner queries; migrations run per object | none needed for this product    |
| One shared D1 with an `owner_id` column | simple, joins                                                                               | one missing `WHERE` leaks everything              | isolation depends on discipline |
| D1 database per owner                   | physical isolation                                                                          | database count limits and provisioning at sign-up | does not scale to many owners   |

## Consequences

- Deleting an owner deletes one object and its directory rows.
- Schema changes are applied by each object on wake, versioned in a table (a `PRAGMA user_version` is refused by Durable Object SQLite).
- A change to routing, auth or storage is 🔴 and needs an ADR.

## Revisit when

- A feature needs queries across owners (it would need a new, explicit, audited path).
