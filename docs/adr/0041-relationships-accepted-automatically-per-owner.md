# 0041. Relationships can be accepted automatically, per owner, and reviewed later

- Status: Accepted (owner decision 2026-12-23)
- Date: 2026-12-23
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Amends: the rule that proposals wait for the owner, for relationships only; facts keep it

## Context

Edge extraction writes each relationship as `proposed`. The graph reads show only `accepted` relationships, so the owner's graph was empty while 5,435 relationships waited for review. The owner asked for them to be accepted automatically and reviewed later.

## Decision

1. Each owner has a relationship review mode: `owner_reviews` (the product default, proposals wait) or `accept_automatically`. The owner sets it with `set_relationship_review`. This owner is set to `accept_automatically` explicitly.
2. In `accept_automatically` a new relationship is written `accepted` with review origin `automatic`. Switching the mode also accepts the proposed relationships that already exist. They are accepted in batches of 200, each batch committed on its own, so no single write holds the owner's object for long. A second run finds nothing left to accept.
3. Every relationship has a review origin, `owner` or `automatic`, never null. The column is added with default `owner`; only accepted rows read it, and an accepted relationship that the owner accepted is `owner`.
4. Relationships return `reviewedByOwner`, so the client AI can say a relationship is not reviewed by the owner. The brief counts the automatic ones as waiting for review. `review_relationship` works on them: accept makes the relationship the owner's, reject hides it.
5. Facts are not part of this decision. They still wait for the owner.

## Options rejected

- Accepting facts the same way: the owner asked for relationships only, and facts carry the facts' review flow, which stays unchanged.
- A separate table for automatic relationships: one column keeps reads, reviews and counts on the same rows.
- Editing the migration list in place: the list is append-only ([ADR 0008](0008-boxes-and-relationships-inside-one-owner.md)).

## Consequences

- The graph shows relationships at once, including some the owner has not seen. Each one says `reviewedByOwner: false`.
- Merge-candidate suggestions are stored as edges, so they are accepted too and show as relationships. This is a visible effect the owner should review.
- The backfill is one pass over the existing proposals, not one transaction. A failure part way leaves some accepted; running it again finishes the job.
- Every new owner starts at `owner_reviews`.

## Reopen when

- The owner wants facts accepted the same way, or merge-candidate suggestions kept out of the graph.
