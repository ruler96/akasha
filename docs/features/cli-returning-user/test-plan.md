# Test plan: CLI for a returning user

Ticked by the tester with evidence (commit hash, log path, counts). Unticked when written.

- [ ] A refused refresh (server answers 400 on the saved token) ends with `akasha login` in the message. Input: spent refresh token in the Keychain. Expected: rejection containing `akasha login`. Test: `session.test.ts` "says to sign in again when the server refuses the saved refresh token".
- [ ] A Keychain write failure after rotation ends with `akasha login`. Test: `session.test.ts` "stops when the new refresh token cannot be saved".
- [ ] A live lock whose holder works past the stale window is not taken over. Test: `session-lock.test.ts` "does not take over a lock whose owner is still working past the stale window".
- [ ] Every command prints its own usage for `--help`, and an unknown command prints all usage. Test: `usage.test.ts`.
- [ ] A verify refused in-band waits the server's seconds and resumes at the same cursor. Test: `verify-command.test.ts`.
- [ ] A verify refused more times than the bound stops. Test: `verify-command.test.ts` "gives up after a bounded number of rate-limit waits".
- [ ] The verify refusal names the seconds until the oldest run leaves the window (audit rows aged 50 s give 9 or 10 seconds). Test: `verify-sources.test.ts`.
- [ ] Import and move report lines contain no full local path. Test: `reference-display.test.ts`.
- [ ] A source with a pointer and no attachment is listed as awaiting; attaching it removes the listing. Test: `media-extraction.test.ts`; CLI lines: `extraction-command.test.ts`.
- [ ] Isolation: the awaiting list is owner-only (the tool is owner-only, scope unchanged). Reviewer to confirm.
