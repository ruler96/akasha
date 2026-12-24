# Runbooks

Step-by-step procedures a person follows by hand, kept in the repository beside the configuration they describe.

Every runbook step has an expected result and an `If it fails` line. Agents never run a runbook, except `set-up-for-development`, the read-only steps of `open-source`, and `self-host-with-an-agent`, `deploy` and `cut-over-to-unified-tables` when the owner asks.

## Runbooks

- [Set up akasha for development](set-up-for-development.md): an agent takes a machine from nothing to a green local gate, behind a one-line prompt.
- [Open source](open-source.md): the pre-flight over the whole history before the repository goes public, and the settings to turn on after the flip, with the dated run log.
- [Self-host akasha with an agent](self-host-with-an-agent.md): an agent takes an owner's Cloudflare account from nothing to a live server with the first invite.
- [Deploy](deploy.md): the routine deploy, its live checks, the rollback, and creating or re-enrolling invites.
- [Cut over to the unified tables](cut-over-to-unified-tables.md): the production move from the per-box tables, with a bookmark, counts before and after, a privacy smoke check and the rollback criteria.
- [Brain point-in-time recovery](brain-point-in-time-recovery.md): bookmark one owner's brain before a migration, and restore it to the bookmark, with the confirmation and the record in the directory.
- [Run the end-to-end flows](run-the-end-to-end-flows.md): the throwaway local server, the virtual passkey browser and the real CLI walk every owner-facing flow on synthetic data.
- [Test the CLI in bare containers](test-the-cli-in-containers.md): the CLI installed in bare Linux, Alpine and Ubuntu images with no Keychain and no media tools, against a fake server, as a pass/fail matrix.
