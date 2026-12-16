# 0003. The Jev verifier only flags, and rules hold a raise-only sensitivity floor

- Status: Accepted
- Date: 2026-12-16
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: the primeiro-cerebro PoC (rules classifier, Jev verifier, benchmark results)

## Context

A client AI proposes a classification; a wrong sensitivity leaks intimate memory to a role that must not see it, and a wrong domain hides it from the role that needs it. Two checkers exist: deterministic rules (patterns for health, legal, money, intimacy, secrets, injection) and Jev, TypeSafe's verifier, which answers yes/no questions about an item.

## Decision

- Rules own a sensitivity floor per item. The stored sensitivity is the maximum of the client's proposal and the floor; it can be raised, never lowered, by anything.
- Jev answers questions built from the item and the proposal. Its answers produce flags only: `domain_mismatch`, `higher_sensitivity`, `verifier_unavailable`. A flag lands in the review queue; it never rewrites a domain, a sensitivity or a fact.
- A Jev outage stores the item with `verifier_unavailable` and the rules floor applied. Nothing is dropped or blocked on the verifier.
- Only a person (or the owner's own agent through `review_fact` and `correct_fact`) changes data after a flag. `review_fact`, `correct_fact` and `forget` are owner-only tools, like `merge_entities`: no other role can accept, reject, rewrite or erase what the owner stored; other roles only propose facts through `submit_enrichment`.
- **What leaves the server.** When `TYPESAFE_API_KEY` is set, the first 90,000 characters (`VERIFIER_CHARACTER_LIMIT`) of every text passed to `remember` are sent to TypeSafe so Jev can answer its questions. Nothing else is sent: no owner id, no title, no graph. The key is optional. Leaving it unset disables the call: nothing is sent and every memory carries `verifier_unavailable`, with the rules floor applied as in an outage. The README states this in its Privacy section.

## Alternatives considered

| Option                               | Pros                                                     | Cons                                                   | Why not                          |
| ------------------------------------ | -------------------------------------------------------- | ------------------------------------------------------ | -------------------------------- |
| Flag only, raise-only floor (chosen) | a verifier mistake cannot lose or expose data; auditable | flags need a reviewer                                  |                                  |
| Jev overrides the proposal           | fewer reviews                                            | a wrong verdict silently changes or lowers sensitivity | a leak path we cannot see        |
| Client's proposal is final           | simplest                                                 | a hostile or sloppy client lowers sensitivity          | breaks the isolation promise     |
| Block until verified                 | strongest check                                          | an outage stops intake                                 | availability matters for capture |

## Consequences

- Sensitivity is monotonic: no code path lowers it except an explicit owner action recorded as a correction.
- Tests pin the floor (a lower proposal is raised) and the no-write guarantee of the verifier.

## Revisit when

- The benchmark shows Jev precise enough to auto-apply a class of flags.
