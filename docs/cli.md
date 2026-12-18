# Command line reference

`akasha` is the command line of your akasha server (`tools/cli`). It talks only to that server. Set it up in [connect your AI](connect-your-ai.md#command-line) and read this page when you need a command, a flag or a file format.

## Every command and flag

The block below is generated from the CLI's own usage text, so it cannot drift from the code.

<!-- generated:cli-usage -->
```text
usage: akasha export --out <directory> [--force] [--with-media] [--resume]
       usage: akasha import (--plan <plan.jsonl> [--boxes <boxes.json>] [--on-floor-above-box suggested|fail] | --from-export <directory>) [--dry-run] [--max-verify-usd <amount>] [--prepare-locally]
       usage: akasha verify --box <slug> [--dry-run] [--include-unrecorded]
       usage: akasha extraction [--retry-failed]
       usage: akasha move --to <box> (--source-id <id> | --reference <external reference>)...
       usage: akasha login [--url <address>]
       usage: akasha logout
       usage: akasha whoami
       usage: akasha setup [--marketplace <repository or path>] [--url <address>]
```
<!-- /generated:cli-usage -->

Every command prints its own usage for `--help`, for example `akasha move --help`.

## Sign-in and the session

- `akasha login [--url <address>]` opens your browser for the passkey sign-in and keeps the refresh token in the macOS Keychain. The default address is the production server; pass `--url` for another one.
- `akasha whoami` prints the server version, your role and the counts. `akasha whoami --verbose` also prints the last 20 lines of the session log.
- `akasha logout` deletes the Keychain item. Revoke the connection in the app or with `revoke_connection` to cut the grant off on the server too.
- `akasha setup [--marketplace <repository or path>] [--url <address>]` installs the Claude Code plugin, signs in if needed and runs `whoami`. It is safe to repeat.
- The access token lasts 15 minutes and the CLI refreshes it a minute before it expires. Each refresh rotates the refresh token. A refresh token unused for 30 days expires.
- A refresh request that times out (45 seconds) is retried once with the same refresh token, so a lost response does not drop the session. If that retry is refused too, the command stops with `The session may have been rotated by a lost response: run \`akasha login\` to sign in again`.
- If the server refuses the stored refresh token, or the Keychain cannot save the rotated one, the command stops with `The session has ended and cannot be renewed: run \`akasha login\` to sign in again`. Run `akasha login`, then the command again.
- Every refresh attempt appends one line to `~/.config/akasha/session.log` (mode 600): time, process id, command, how long the command waited for the lock, whether it took over a stale lock, the server's answer or `timeout`, whether the Keychain saved the token, and elapsed milliseconds. The log never holds a token.
- Commands that run at the same time share one lock, so they never rotate the same refresh token twice. A command waits for the lock for up to three minutes before it stops with `Another akasha process is refreshing the session`.
- With `AKASHA_URL` and `AKASHA_TOKEN` set (outside macOS, or in CI) the CLI skips the Keychain and does not refresh. When the token expires, the command stops on the 401: set a new `AKASHA_TOKEN` and run the same command again.
- `AKASHA_KEYCHAIN_SERVICE` and `AKASHA_OPEN_PROGRAM` replace the Keychain service name and the program that opens the sign-in page.

## Rate limits and retries

`akasha verify` has its own owner rate limit, described in [Verify](#verify).

When the server answers HTTP 429 the CLI waits for the `Retry-After` header when it has one, otherwise it backs off exponentially from 2 seconds with jitter. No single wait exceeds 60 seconds, and a request gives up after 12 retries. A media upload (a PUT) that fails with a 5xx status is retried up to 3 times. You do not need to back off yourself: let the command run, or run it again later, and it resumes.

## Progress

Every long command (`export`, `import`, `restore` from an export folder, `verify`, `move`) writes a progress line to stderr at least every 5 seconds, also while it waits on the server or on a rate limit. The line names the phase, how much is done over the total when the total is known, the rate per second and the time left:

```
export: fetching pages, 500 of 1000 records, 100 per second, ETA 00:05
```

The line is a heartbeat, not a log: it repeats the latest state, and a command that finishes in under 5 seconds may print nothing. Stdout carries only the final report, so a pipe or a redirect of stdout keeps its content.

## Export

`akasha export --out <directory> [--force] [--with-media] [--resume]` writes a folder with one Markdown file per source, one per entity, `records.jsonl` with every raw record and `manifest.json` with the counts. The record kinds are listed in [the export section](connect-your-ai.md#export-your-brain).

- The folder is written beside its destination and renamed into place, so a failed export leaves nothing half written.
- Files are created with mode `600` and folders with `700`.
- A non-empty destination is refused unless you pass `--force`, which replaces it.
- The export reads the brain as it was at its first page: records written while it runs are left for the next export. It fails only when records are deleted while it runs, in which case run it again.
- Each page received is kept in `<directory>.partial.jsonl` (mode `600`, plain text of your records). If the export stops partway, run it again with `--resume` and it continues from the last page; a run without `--resume` starts over and removes that file. The file is removed once every page is received. If you will not resume, delete it by hand: it holds your records in clear.
- A resumed export is the brain as it was at the first page of the run that wrote the file: records forgotten since then are still in it. Start over without `--resume` to leave them out.

## Import

`akasha import` takes one of two sources, and `--boxes` only goes with `--plan`:

- `--plan <plan.jsonl>` loads a plan you wrote.
- `--from-export <directory>` restores a folder made by `akasha export --with-media`, against an empty brain.

### The plan file

A plan is JSON Lines: one item per line, blank lines ignored. Each item:

| Field | Required | Meaning |
| --- | --- | --- |
| `externalReference` | yes | Your id for the item, unique per box. The server rejects a reference longer than 200 characters. |
| `text` | one of `text` or `path` | The text itself. |
| `path` | one of `text` or `path` | A UTF-8 text file, relative to the plan's folder. An empty file is an error. |
| `mediaPaths` | no | Files to attach: `[{ "path": "...", "mime": "..." }]`, paths relative to the plan's folder. |
| `media` | no | SHA-256 hashes of media already uploaded. |
| `verify` | no | `true` asks the Jev verifier to read this item. |

Any other field, such as `box`, `originalDate` or `title`, is passed to the server as written. An invalid line stops the run before anything is sent, and the error names every bad line as `Plan line <n>: <reason>`.

Text longer than 200,000 characters, or longer than 256 KiB in UTF-8, is not sent inline. The CLI sends a short pointer as the item's text and attaches the full text as a text file, so nothing is cut.

### The boxes file

`--boxes <boxes.json>` is an array of `{ slug, name, domain, sensitivity, restricted, description }`. Boxes that do not exist are created before the items. A box that already exists with other settings is reported as differing and left unchanged.

### Sensitivity floor

When the server raises an item above its box's sensitivity, `--on-floor-above-box suggested` (the default) resends the item to the box the server suggests and lists the move in the report. `--on-floor-above-box fail` reports the item as a failure instead.

### Verification cost

Items with `verify: true` that are not done yet are priced before anything is sent. The estimate counts the characters the verifier reads (at most 90,000 per item) and is printed by `--dry-run`. `--max-verify-usd <amount>` stops the run before any request when the estimate is above that amount, and the error says nothing was sent. A dry run sends nothing.

### Media preparation

When the server can prepare media, the CLI uploads and attaches the originals and the server prepares the renditions. Ask the server first with `preparesMedia` in `extraction_status`. When it cannot, or when you pass `--prepare-locally`, the CLI prepares them on your machine with `ffmpeg`, `pdftotext`, `pdftoppm` and `sips` (ImageMagick elsewhere). A missing tool stops the run and names the tool. The originals already imported stay, and the same command finishes the renditions once the tool is installed.

### State file and resuming

Progress is recorded in a state file, written with mode `600` and replaced atomically after each batch:

- A plan writes `<plan>.state.json` beside the plan.
- An export restore writes `import.state.json` inside the export folder.

Running the same command again skips every item the state file lists as done, when its reference and content hash are unchanged, without asking the server. Items that changed are sent again as a new version. Media already uploaded is not uploaded again. Deleting the state file makes the CLI ask the server for every item again; the server then reports content already in the box as skipped, with the reason `Same content is already registered in this box`, so nothing is stored twice.

### Duplicates and moves

Content is deduplicated by its hash within a box. A second item with the same content is reported as skipped and is not stored again, and its external reference is **not** recorded on the existing source. So `akasha move --reference <that reference>` finds nothing. Move the existing source by its id with `--source-id`.

## Extraction

`akasha extraction` prints the count of inputs per extraction status and lists each `failed`, `too_large` and `held` input with its reason, and pages through every such input and every source awaiting its attachment. A `held` input also shows its current box, its floor and the box that fits it, as import suggests it. `akasha extraction --retry-failed` runs up to 20 `failed` jobs again from their first attempt (run it again for more), through the same background runner, and prints how many it queued. A job whose media preparation failed is prepared again too; its reason still shows until it runs again. The owner can call the same action from an MCP client with `extraction_retry_failed`. Its summary also prints `awaiting attachment N`: the number of sources whose full text is only a pointer until its text file is attached. Each one is listed by source id and text file hash, so you can find them. Running the same `akasha import` plan again attaches the missing files. The statuses are listed in [the import section](connect-your-ai.md#import-your-notes).

## Verify

`akasha verify --box <slug> [--dry-run] [--include-unrecorded]` asks the Jev verifier to read the sources of a box whose verification was requested at intake but not answered. `--dry-run` prints the number of sources and the estimated cost and sends nothing. The real run goes page by page. When the owner rate limit is reached it prints `rate limit reached: waiting <N>s, then continuing from the same page`, waits the seconds the server names and continues from the same page. It waits at most 10 times in one run; then it stops with the refusal, and running the command again resumes where it stopped. Sources already verified are not sent twice. Sources the verifier could not answer for stay unverified and are counted as `unavailable`. `--include-unrecorded` also verifies sources stored before verification requests were recorded; read the dry run's cost first.

## Move

`akasha move --to <box> (--source-id <id> | --reference <external reference>)...` moves sources to another box. Both flags repeat, and the server takes them in chunks.

The report prints `moved N, M already in the box, K failed`, then one line per failure with the reason the server gave: for example `Source not found`, `Target box is archived`, `The target box already holds the same content or the same external reference`, or `The external reference matches sources in more than one box; move by source id`.

## Errors and local paths

The report lines of `akasha import` and `akasha move` name each file by its basename, never its full local path. A failure reason that repeats a path is shown with the basename too. The full path stays in the state file, which is written with mode `600`.

Errors from a plan name the file they read, and a file that is not UTF-8 is reported with its full local path. Before you paste an error into a bug report or a chat, remove the paths you do not want to share.
