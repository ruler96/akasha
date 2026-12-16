# 0005. Invite-only sign-up with passkeys, no email and no passwords

- Status: Accepted; amended by [0007](0007-multi-tenancy-as-built-challenges-in-kv-and-reenroll-by-invite.md)
- Date: 2026-12-16
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: the single-tenant PoC; the intimate nature of the data

## Context

akasha is open source and self-hostable, and its data is intimate. Open sign-up invites abuse and storage cost; passwords and email reset links are the commonest account-takeover paths and need a mail provider.

## Decision

- Sign-up needs an invite: a one-time, expiring link created by the operator from the CLI, never from a public form.
- Authentication is WebAuthn passkeys only. There are no passwords and no email address anywhere in the data model, so there is no reset-by-mail path.
- Redeeming an invite creates the owner, registers the first passkey and consumes the invite in one step. A replayed or expired invite is refused with the same answer as an unknown one.
- Further passkeys are added from a signed-in session; recovery is another registered passkey or the operator issuing a new invite after identity checks outside the system.

## Alternatives considered

| Option                         | Pros                                             | Cons                                                 | Why not                                    |
| ------------------------------ | ------------------------------------------------ | ---------------------------------------------------- | ------------------------------------------ |
| Invites plus passkeys (chosen) | no passwords, no mail, no public sign-up surface | a lost passkey with no second one needs the operator | acceptable for a small invite-only product |
| Email magic links              | familiar, easy recovery                          | a mail provider, a takeover path through the inbox   | adds the weakest link                      |
| Passwords                      | universal                                        | breaches, resets, hashing policy                     | worse security for intimate data           |
| Open sign-up                   | growth                                           | abuse, cost, support                                 | contradicts the product stage              |

## Consequences

- The operator CLI is the only invite creator; invites are hashed at rest and audited.
- Passkeys are origin-bound: the relying party id is configuration, tested.
- A change to sign-up or credentials is 🔴 and needs an ADR.

## Revisit when

- Account recovery by the operator becomes a support burden, or open sign-up is wanted.
