# Runbooks

Step-by-step procedures a person follows by hand, kept in the repository beside the configuration they describe.

Every runbook step has an expected result and an `If it fails` line. Agents never run a runbook, except `set-up-for-development` and the read-only steps of `open-source`.

## Runbooks

- [Set up akasha for development](set-up-for-development.md): an agent takes a machine from nothing to a green local gate, behind a one-line prompt.
- [Open source](open-source.md): the pre-flight over the whole history before the repository goes public, and the settings to turn on after the flip, with the dated run log.
