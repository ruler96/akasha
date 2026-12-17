# Run the end-to-end flows

A person or an agent runs the whole owner-facing path against a throwaway local server on port 8789, with synthetic data only. Nothing touches Cloudflare, `.env` files, another local server or the Keychain items of the owner.

1. **Check the machine.** Chrome is installed (the test drives it through Playwright's `chrome` channel), port 8789 is free, and `pnpm install` has run.
   Expected: `lsof -iTCP:8789 -sTCP:LISTEN` prints nothing.
   If it fails: another process holds the port; stop that process or wait for it, never kill a server that is not yours.

2. **Run it.** From the repository root run `pnpm e2e`. Set `TMPDIR` to a scratch folder to keep the temporary state out of the system temporary folder.
   Expected: both test files pass in about half a minute and the command exits 0. The server, its persisted state and the temporary Keychain service `akasha-e2e-<uuid>` are gone afterwards.
   If it fails: the assertion names the flow. The server log of the run is `server.log` in the temporary folder `akasha-e2e-*`, kept only while the run lasts; run `pnpm e2e` again with the failing test narrowed by `pnpm --filter @akasha/e2e exec vitest run -t "<name>"`.

3. **Know what it skips.** The command line flow needs the macOS Keychain and skips elsewhere; the `claude plugin validate` checks skip without the `claude` binary. The run is not part of `pnpm verify`, because it needs a browser and a free port.
   Expected: on macOS with Claude Code installed nothing is skipped.
   If it fails: a skipped flow is reported by the test runner as skipped, never as passed.
