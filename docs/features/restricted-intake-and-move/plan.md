# Plan

- [ ] Floor divergence helper in core; restricted boxes accept raised content in the shared intake
- [ ] Move statements in core and the owner tool `move_sources`
- [ ] `akasha move` with a fake server
- [ ] ADR 0014, tool table and CLI text in `docs/connect-your-ai.md`

| Step | What breaks | Signal | Back out |
| ---- | ----------- | ------ | -------- |
| Move statements | A box column left behind | `PRAGMA foreign_key_check` or a row in the old box | Move the source back |
