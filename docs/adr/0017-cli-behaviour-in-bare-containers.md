# 0017. The CLI behaves the same in bare containers: no Keychain, no media tools, no locale

- Status: Accepted
- Date: 2026-12-18
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [ADR 0011](0011-hook-authentication.md) (the refresh token lives in the macOS Keychain), [ADR 0016](0016-cli-renditions-are-made-locally-and-attached.md) (missing tools stop the run), the owner's request that the CLI is tested in bare Docker containers to catch failures nobody has seen

## Context

The CLI is developed on a Mac with a Keychain, Homebrew, ffmpeg and poppler. A stranger may run it on Linux, in a container, without a home directory, without a Keychain, without media tools and without a locale. A matrix of bare images (`tools/cli/docker`, runbook `docs/runbooks/test-the-cli-in-containers.md`) runs the built bundle the way a stranger would, against a fake server on an internal network, and found these failures:

- Every command crashed at startup when the process had no home directory: the session lock resolved the home directory while the module loaded.
- `login` started the OAuth registration and the callback server before it learned that no Keychain exists, then died with a message about a 404 from the server.
- `whoami` without a token reported the Keychain as the problem, not the missing token.
- `AKASHA_URL=http://...` was accepted for every command except `login`, so the bearer token could travel in clear text.
- A plan file with a Latin-1 text file was imported silently with replacement characters, which corrupts the owner's text.
- `akasha --help` was read as an export and failed.
- A TIFF or HEIC on Linux stopped with "run the import on a Mac", a dead end, because `sips` exists only on macOS.
- The install hints named only Homebrew.
- A 500 on one multipart part ended the whole import, although the upload checkpoints each part.

## Decision

- **No Keychain.** `Keychain.isAvailable` says whether the platform has one. Without it, a read reports that nothing is stored, a write or remove refuses with the message that names `AKASHA_URL` and `AKASHA_TOKEN`, and `login` refuses before it opens a browser or a callback server. `whoami` with `AKASHA_TOKEN` works; without it, it says `Not signed in`.
- **Tokens only over https.** `AKASHA_URL` is validated like `--url`: https, or a loopback address. The check lives in `originOfAddress` in `oauth-client.ts`, used by every command.
- **The session lock is lazy.** Its path is resolved when the lock is used. A missing home directory fails only the commands that take the lock, with `NO_HOME_DIRECTORY_MESSAGE`.
- **Text must be UTF-8.** A plan line that points to a file that is not UTF-8 fails that plan with the file name, before any upload. Text is never re-encoded with replacement characters.
- **A plan is validated before anything is sent.** A missing or empty file stops the plan with the line number and the file name. Nothing is uploaded for a plan that does not validate.
- **Install hints cover the three platforms that matter:** `brew install` on macOS, `apt-get install` on Debian and Ubuntu, `apk add` on Alpine, for ffmpeg (with ffprobe) and for poppler (pdftotext, pdftoppm).
- **Conversion depends on the platform.** TIFF and HEIC become JPEG with `sips` on macOS and with `ffmpeg` elsewhere. An ffmpeg build that cannot read a HEIC fails only that file's rendition, by hash, and the run continues.
- **Idempotent PUTs are retried on server errors.** A 5xx on a `PUT` (a media part or a whole media file) is retried up to `SERVER_ERROR_MAX_RETRIES` times with the same backoff as a 429. A `POST` is never retried for a 5xx, because the wrapper cannot know that a tool call is idempotent.
- **`--help` prints the usage and exits 0.**
- **`setup` without `claude` prints the commands and exits 0.** This is the designed "print the commands" mode. Unchanged.

## Alternatives considered

| Option | Pros | Cons | Why not |
| ------ | ---- | ---- | ------- |
| Store the refresh token in a file under `~/.config` when there is no Keychain | Works everywhere | A long-lived secret at rest without OS protection; contradicts ADR 0011 | The token stays in the environment or in the Keychain |
| Decode text with replacement characters when it is not UTF-8 | Imports everything | Silently corrupts the owner's memory | Refusing by name is the only safe option; the owner converts the file |
| Add ImageMagick for HEIC and TIFF on Linux | Covers HEIC | One more system tool, and its HEIC support has the same build question | ffmpeg is already required for video; HEIC on Linux depends on the build and is reported per file |
| Retry every 5xx | Fewer failed runs | Repeats tool calls whose effect is unknown | Retry is limited to the method that is idempotent by definition |
| Fail the whole import on one bad rendition | Strict | One corrupt video stops a backlog | Each rendition fails by its own hash; the next run retries it |

## Consequences

- The matrix runs nine rows: seven bare (one of them amd64 under emulation) and two with ffmpeg and poppler installed. Every row runs the 33 CLI checks and the 14 real-server checks; bare rows add the media-absent checks, the fault group (429s, a failed part, a kill after the first batch, a kill after a part checkpoint) and the expiry check; tools rows add the media-present checks. All pass on Node 20, 22 and 24, on Debian, Ubuntu, Alpine and Node's official images.
- `tools/cli/package.json` declares Node `>=20`, the lowest supported line that the matrix runs (18 is end of life). The repository root still declares `>=24`; the CLI bundle targets Node 24 in esbuild, so the floor is a promise checked by the 20 row, not a build setting.
- A plan with one bad file imports nothing. This is stricter than per-item failure; the owner gets the line and file name before any upload, and a dry run shows the same.
- The 33 CLI checks talk to a fake server (`tools/cli/docker/fake-akasha-server.ts`) that wraps the CLI's own in-process fakes. The 14 real-server checks run the CLI against `wrangler dev --local` on the host, through a forwarder container; they cover import, rerun, oversized text, media with and without tools, extraction, move, export, restore into a second owner, and verify dry run. The real group shares the forwarder container's network, so it is not isolated from the internet the way the fake rows are.
- `import --dry-run` checks every plan line against the server's import item schema (now shared from `@akasha/core`) and lists each refused line with its field; a plan with any refused line imports nothing, dry run or not.
- Media added to an item that was already imported is uploaded on the rerun, so its photos attach without creating the source again. Before, the attach failed with `Media is not uploaded`.
- A server error shows its status and a bounded, one-line message; bearer and access tokens in it are replaced with `[redacted]`.
- A server export with `media_job` records failed in the CLI's export schema. The CLI now accepts them; restore of those records is covered by the real-server restore check.
- HEIC on Linux is only as good as the installed ffmpeg. A build without HEIF support fails each HEIC file's rendition by hash.

## Evidence

- Unit tests: `session-lock.test.ts` (lock does not touch the home directory until used), `keychain.test.ts` (no Keychain reads as nothing stored, refuses writes), `login-command.test.ts` (refuses before the browser), `session.test.ts` (no session for a plain http address), `import-command.test.ts` (non-UTF-8 text refused by name; oversized text sent with a media type the server accepts), `records.test.ts` (export page with media jobs), `retry-fetcher.test.ts` (5xx retried on PUT only, bounded), `media-preparer.test.ts` (per-platform hints and conversion).
- Matrix: `pnpm --filter @akasha/cli test:docker` prints one row per image and writes `tools/cli/docker/.build/matrix-results.json`. Result on this branch: every row PASS (see the PR description).

## Revisit when

- The owner decides the supported Node range (`engines`).
- The server publishes export fixtures in the restore contract; the matrix then round-trips real records.
- HEIC on Linux is needed for real: pick a converter and add it to the hints.
- The server's extraction contract changes the `attach_media` or `extraction_status` shapes the fake answers.
