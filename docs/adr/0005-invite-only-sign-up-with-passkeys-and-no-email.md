# 0005. Invite-only sign-up with passkeys, no email and no passwords

- Status: Accepted; amended by [0007](0007-multi-tenancy-as-built-state-placement-and-owner-tools.md)
- Date: 2026-12-16
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: the single-tenant PoC; the intimate nature of the data

## Context

akasha is open source and self-hostable, and its data is intimate. Open sign-up invites abuse and storage cost; passwords and email reset links are the commonest account-takeover paths and need a mail provider.

## Decision

- Sign-up needs an invite: a one-time, expiring link created by the operator from the CLI, never from a public form.
- Authentication is WebAuthn passkeys only. There are no passwords and no email address anywhere in the data model, so there is no reset-by-mail path.
- Redeeming an invite creates the owner, registers the first passkey and consumes the invite in one step. A replayed or expired invite is refused with the same answer as an unknown one.
- There is no browser session, so further passkeys and recovery come from a re-enroll invite issued by the operator (`--owner <ownerId>`) after identity checks outside the system. A re-enroll invite expires in 15 minutes (`OWNER_INVITE_TTL_SECONDS`); a normal invite lasts 7 days. Its registration options use a neutral user name and no `excludeCredentials`, so the page leaks neither the display name nor the credential ids of the owner.
- The owner lists and removes passkeys with the owner-only tools `list_passkeys` and `revoke_passkey`. The last passkey cannot be revoked. A passkey added by a re-enroll invite shows up in `list_passkeys`. Revoking a passkey deletes it and, in the same transaction, cuts off every session signed in until then (the grants are also revoked, before and after), so every connected AI signs in again: a passkey planted through a stolen link cannot keep a session alive after the owner removes it.
- **Accepted residual risk: the re-enroll link is a bearer secret.** Whoever holds a re-enroll link for 15 minutes (`OWNER_INVITE_TTL_SECONDS`), before it is used, can add a passkey to that owner and then sign in as every role, `owner` included. The mitigations are: the link expires in 15 minutes and works once; it is created only by the operator after an identity check outside the system; send it only over a channel you trust; the added passkey appears in `list_passkeys` (check it after every re-enroll); and `revoke_passkey` removes it and ends every grant. No further control is planned, because there is no second factor to ask for once the only passkey is lost.

## Alternatives considered

| Option                         | Pros                                             | Cons                                                 | Why not                                    |
| ------------------------------ | ------------------------------------------------ | ---------------------------------------------------- | ------------------------------------------ |
| Invites plus passkeys (chosen) | no passwords, no mail, no public sign-up surface | a lost passkey with no second one needs the operator | acceptable for a small invite-only product |
| Email magic links              | familiar, easy recovery                          | a mail provider, a takeover path through the inbox   | adds the weakest link                      |
| Passwords                      | universal                                        | breaches, resets, hashing policy                     | worse security for intimate data           |
| Open sign-up                   | growth                                           | abuse, cost, support                                 | contradicts the product stage              |

## Consequences

- The operator CLI is the only invite creator; invites are hashed at rest and recorded by the row's timestamps.
- Passkeys are origin-bound: the relying party id is configuration, tested.
- A change to sign-up or credentials is 🔴 and needs an ADR.
- A re-enroll link is as sensitive as a password reset link. Treat it that way.

## Revisit when

- Account recovery by the operator becomes a support burden, or open sign-up is wanted.
