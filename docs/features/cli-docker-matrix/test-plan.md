# Test plan: CLI in bare containers

Executed by the author of the change, not by an independent tester. Evidence is the matrix run and the unit suite on this branch.

## Matrix (`pnpm --filter @akasha/cli test:docker`)

- [x] Bare images: node 20, 22, 24 (slim); node 22 alpine; debian stable with distro nodejs; ubuntu 24.04 with NodeSource node 24; node 24 slim on amd64 (emulated).
- [x] Tools images: node 24 slim and node 22 alpine with ffmpeg and poppler installed.
- [x] Groups: `cli` (33 checks), `media-absent` (6), `media-present` (7, tools rows), `faults` (4), `expired` (1), `real` (14, against `wrangler dev --local` with a throwaway database).
- [x] Each row passes on the final code (see the PR description for the table and the run).

## Edge cases (each one is a check in `tools/cli/docker/scenarios.ts`)

- [x] `--help`, `--version`, unknown command, usage errors for each command
- [x] login without a Keychain, logout, whoami without and with a token, whoami with an unwritable HOME
- [x] plain-http AKASHA_URL refused; unreachable server fails without a stack trace
- [x] export, export refused without `--force`, export into a path with accents, spaces and emoji
- [x] import dry run writes no state; rerun is idempotent
- [x] non-UTF-8 text refused by name; empty text refused by name; missing media stops the plan before upload
- [x] unicode and symlinked media; 5 MB text; 300 MB sparse video stops with the install hint in under a minute
- [x] video, audio over 20 MB, scanned PDF, TIFF and HEIC without tools stop with the install hint
- [x] speech and keyframes from a video with sound; keyframes from a silent video; scanned PDF to pages; TIFF and HEIC converted or failed per file; a corrupt video fails its rendition only; rerun attaches nothing new
- [x] 429s retried; a 5xx on a multipart part retried; killed after the first batch and resumed; killed after a part checkpoint and resumed; expired token names `akasha login`
- [x] extraction, move, verify dry run, restore dry run, setup without claude
- [x] real server: whoami, rejected token, text import, rerun, oversized text as attachment, Latin-1 refused, PNG without tools, TIFF with and without tools, extraction jobs failing cleanly, move, export, restore into a second owner, restore rerun, verify dry run

## Unit suite (`pnpm --filter @akasha/cli test`)

- [x] 160 tests pass, including the new regression tests listed in ADR 0017.

## Not covered

- [ ] `attach_media` backfill of renditions to items imported earlier without tools.
- [ ] Extraction that succeeds: the local server has no Workers AI, so every job ends failed.
- [ ] A real network partition (the kill is a process kill at a checkpoint).
