# Test plan: Session handoff across AIs

Each box is ticked with evidence (commit hash, log path, counts) by the tester.

## Unit (libs/core)

- [ ] **U1** `insertHandoffStatement` stores the JSON arrays and the source ids it is given; input `decisions: ['a','b']` reads back `["a","b"]`.
- [ ] **U2** `visibleHandoffsStatement` for role mentor with `allowedBoxes: null` excludes a restricted box's handoff; expected: absent from the rows.
- [ ] **U3** `visibleHandoffsStatement` with `allowedBoxes: ['home-personal']` excludes a handoff in `money-secret`.
- [ ] **U4** closed handoff (`closed_at` set) is absent from the visible list.
- [ ] **U5** `trimPickupsStatement` with 21 pickups keeps the newest 20; expected: the oldest pickup is gone.
- [ ] **U6** brief count statement returns `open` and `newest` for visible open handoffs only.
- [ ] **U7** export page of kind `handoff` returns the box id as `boxId`; restore maps `boxId` through `restore_map` for kind `box`.

## Server (apps/server/test/handoffs.test.ts)

- [ ] **S1** `handoff` with a visible box returns `{ handoffId, sensitivity, injectionSuspected }`; `handoffs` lists it newest first.
- [ ] **S2** `handoff` to an unknown box returns `Box not found`.
- [ ] **S3** `handoff` with a domain different from the box returns `Box <slug> is for domain <domain>`.
- [ ] **S4** `handoff` whose floor is above the box sensitivity returns the fit message and stores nothing.
- [ ] **S5** `handoff` referencing one readable and one unreadable source id stores only the readable one; `resume_handoff` by the owner returns the readable one only.
- [ ] **S6** `resume_handoff` by a mentor connection without the restricted box returns `Handoff not found` for a handoff in that box (same text as an unknown id).
- [ ] **S7** `resume_handoff` records a pickup with the calling model; a second resume adds a second pickup; the handoff stays open.
- [ ] **S8** `close_handoff` then `resume_handoff` returns `Handoff not found`; `handoffs` no longer lists it.
- [ ] **S9** `close_handoff` by a connection that cannot see the box returns `Handoff not found` and changes nothing.
- [ ] **S10** `handoff` text with an injection pattern returns `injectionSuspected: true`; `resume_handoff` result carries the untrusted tag.
- [ ] **S11** `handoffs` with `limit` 1 and `beforeId` pages through two handoffs without repeats.
- [ ] **S12** `brief` returns `handoffs: { open: 2, newest: <title> }` for the owner and `open: 1` for a mentor that sees one of them.
- [ ] **S13** field over the limit (title of 201 characters, 21 decisions) is rejected with a validation error and nothing is stored.

## Isolation

- [ ] **I1** owner A's handoff is not reachable from owner B's object (different `withBrain` owner, id from A returns `Handoff not found`).
- [ ] **I2** a non-owner role with a sensitivity above its role cannot list or resume a handoff of that sensitivity.

## Export and restore

- [ ] **E1** `export_records` includes the handoff and its pickups; `restore_records` into an empty object reproduces both with the box mapped.

## Edge cases

- [ ] **X1** a handoff with no source ids and no decisions stores empty arrays and resumes with empty arrays.
- [ ] **X2** a handoff whose only referenced source is unreadable resumes with `sources: []`.

## Refutation of the riskiest claims

- Claim: an unreadable referenced source never leaks its title. Refutation attempt: resume after the source is moved to a restricted box (S5 variant).
- Claim: a handoff never lands below its floor. Refutation attempt: S4 with a secret-level text into a personal box.
- Claim: resume by a second AI does not close the handoff. Refutation attempt: S7.
