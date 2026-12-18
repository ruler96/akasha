# CLI for a returning user

**Status:** Building
**Tier:** 🔴 (session refresh touches OAuth tokens; verify and move touch owner data)
**Owner approval:** pending
**ADRs:** [0006](../../adr/0006-oauth-2-1-with-pkce-resource-binding-and-rotating-tokens.md), [0011](../../adr/0011-hook-authentication.md)
**Not changing:** the server's reuse rule (a spent refresh token revokes the grant), the rate limits and their numbers, the import plan format, the state file format.

## Problem

A zero-context owner ran the real CLI against production. Six behaviours broke:

1. After one to two hours every call failed with `Token request refused with status 400`; the owner had to sign in again.
2. `akasha verify` stopped on the owner rate limit and the retries lasted about twenty minutes.
3. `akasha <command> --help` failed with `Unknown option '--help'`.
4. `import` and `move` failure lines printed full local paths.
5. A content duplicate's reference is an alias that `move --reference` cannot find.
6. Sources whose full text is only a pointer, waiting for its attachment, cannot be found.

## Goals

- A refused refresh says so plainly and tells the owner to run `akasha login`.
- Concurrent CLI processes never revoke each other's grant.
- `verify` waits out the rate limit, bounded, with progress, and resumes at the same page.
- Every command answers `--help` with its own usage.
- Failure lines show basenames; full paths stay in the mode-600 state file.
- The owner sees the sources awaiting their attachment.

## Non-goals

- Changing the server's refresh reuse rule or its lifetimes.
- Storing aliases for content duplicates (item 5): this needs a schema decision, see Open questions.

## Design

### Root causes

- **Session lock (item 1).** The file lock treated a live holder as stale after 30 seconds. A holder slowed by the Keychain (a prompt, a slow `security` call) lost its lock; a second process read the same refresh token and rotated it. The server treats the second use as reuse and revokes the grant. Fix: the holder refreshes the lock file's mtime while it works, so only a dead holder goes stale.
- **Unsaved rotation (item 1).** When the Keychain write fails after the server rotated the token, the spent token stays in the Keychain. The fix turns that into the plain sign-in message; the token cannot be recovered without a server grace period, which ADR 0006 rules out.
- **Verify (item 2).** The owner rate limit is returned as an in-band tool error (HTTP 200, `isError`). The transport retry handles only HTTP 429, so it never saw the limit and the run stopped on the first refusal. The window is a rolling sixty seconds over one audit row per verified source. The refusal now counts the batch (`recent + batch > limit` refuses) and names the exact seconds until enough rows leave the window. The CLI waits those seconds, resumes at the same cursor, and stops after ten waits.
- **Help (item 3).** The dispatcher had no per-command help path. `isHelpRequest` checks the argv; `usageOfCommand` maps each command to its usage.
- **Paths (item 4).** Lines print `basename`; a reason that repeats the reference is redacted to the basename. The state file, already mode 600, keeps the full references.
- **Aliases (item 5).** Blocked. `source-intake.ts` returns on a content duplicate before anything is written, so the server keeps no record of the dropped reference. `move --reference` cannot resolve it, and no message can name the duplicate's source without storing that link. The honest answer is a schema decision.
- **Pointer stubs (item 6).** A source whose text is `OVERSIZED_TEXT_POINTER_PREFIX` plus a sha256, with no `source_media` row for that sha256, is awaiting its attachment. The statement reads the pointer from `enrichment_queue`, which keeps the text after enrichment. The prefix moves to `libs/core`.

### Interfaces

- `extraction_status` answer gains `awaitingAttachment: { sourceId, sha256 }[]`.
- `owner-verification-tools` refusal text: `Verification rate limit reached; try again in N seconds` (`verificationRateLimitMessage`, pattern `VERIFY_SOURCES_RETRY_PATTERN` in `libs/core`).
- `usageOfCommand({ command })`, `isHelpRequest({ argv })`, `shortReferenceOf({ reference })`, `redactedReasonOf({ reason, reference })`.

### Failure handling

- A refused refresh or a failed Keychain write ends the session with `SESSION_ENDED_MESSAGE`.
- A verify wait is bounded by `VERIFY_RATE_LIMIT_MAX_WAITS`; past it the run throws the last refusal.
- A heartbeat that fails with anything other than a missing lock file is swallowed for that tick; a stale lock is then taken over as before.
- A holder that hangs while its process lives keeps the lock. The others wait the lock timeout (60 s) and then say another akasha process is refreshing the session; they never rotate the token. This is the chosen trade-off: a stuck `security` call costs a retry, not the grant.
- A heartbeat that keeps failing is silent, so a persistently unwritable lock can still go stale. Known gap, not addressed here.

## Open questions → answers

| Question | Options | Owner's answer | Date |
| -------- | ------- | -------------- | ---- |
| How should `move --reference` find a content duplicate? | (a) store the dropped reference as an alias on the surviving source (schema, ADR); (b) keep it CLI-side in the state file, unusable from `move`; (c) leave "not found" | (c) in this PR: "not found" now says to move by source id. (a) goes to the backlog below | 2026-12-18 |
| Should the lock heartbeat amend ADR 0011? | amend; new ADR | Amend: dated note in ADR 0011 | 2026-12-18 |

## Backlog

- Aliases for content duplicates (option a above): store the dropped reference on the surviving source so `move --reference` finds it. Needs a schema change and an ADR.

## Test strategy summary

Red commits first for each item (see `git log`). Unit tests: `session.test.ts`, `session-lock.test.ts`, `usage.test.ts`, `verify-command.test.ts`, `reference-display.test.ts`, `extraction-command.test.ts`. Server: `verify-sources.test.ts` (window timing), `media-extraction.test.ts` (awaiting attachment).
