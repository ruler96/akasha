# Brain point-in-time recovery

Takes a bookmark of one owner's brain before a risky change, and restores that brain to the bookmark if the change goes wrong. Cloudflare keeps a Durable Object's history for 30 days, so a bookmark is only good for restores inside that window. A restore discards every write made after the bookmark, for that owner only. A person runs it by hand against production, with the operator token and the owner's id.

Before you start, export the operator token in your shell only (see [Deploy](deploy.md), step 2 and 3) and set the owner's id: `export OWNER_ID=<owner id>`.

## Take a bookmark before a migration

1. **Bookmark the brain.** Run:

   ```bash
   curl -sS -X POST "$ORIGIN/operator/brain-recovery" \
     -H "authorization: Bearer $AKASHA_OPERATOR_TOKEN" \
     -H "content-type: application/json" \
     -d "{\"action\":\"bookmark\",\"ownerId\":\"$OWNER_ID\",\"reason\":\"before migration <name>\",\"requestedBy\":\"<your name>\"}"
   ```

   Take `<origin>` from `PUBLIC_ORIGIN` under `[env.production.vars]`, as `ORIGIN`.
   Expected: `{"ownerId":"...","kind":"bookmark","bookmark":"..."}`. Write the bookmark down with the time; the directory also stores it, with the reason and the instant.
   If it fails: `404` with `owner_not_found` means the owner id is wrong; `401` means the operator token in your shell is not the Worker's `OPERATOR_TOKEN`; stop and do not run the migration.

2. **Run the migration.** Only after step 1 returned a bookmark, follow [Deploy](deploy.md), step 4 onward.
   Expected: the migration finishes and the live checks pass.
   If it fails: go to the restore below with the bookmark from step 1.

## Restore a brain to a bookmark

1. **Confirm the bookmark.** The restore refuses to run unless `confirmation` is exactly the bookmark, so copy the bookmark from step 1 of the bookmark section. The restore also discards every write made after it.

2. **Restore.** Run:

   ```bash
   curl -sS -X POST "$ORIGIN/operator/brain-recovery" \
     -H "authorization: Bearer $AKASHA_OPERATOR_TOKEN" \
     -H "content-type: application/json" \
     -d "{\"action\":\"restore\",\"ownerId\":\"$OWNER_ID\",\"bookmark\":\"$BOOKMARK\",\"reason\":\"<why>\",\"requestedBy\":\"<your name>\",\"confirmation\":\"$BOOKMARK\"}"
   ```

   Expected: `{"ownerId":"...","kind":"restore","status":"completed","bookmark":"..."}`. `completed` means the brain answered a call after its restart, which proves the restart happened and the brain serves again. It does not by itself prove the data equals the bookmark: check that with step 3.
   If it fails: `400` with `confirmation_mismatch` means the confirmation does not equal the bookmark, and nothing was armed. `500` with `"status":"failed"` names the step in `failure`. `store` means the armed row could not be written, so nothing was armed. `arm`, `restart` or `confirm` mean the row is `failed`; check the brain before trying again. `settle` with the message `restore armed, record not updated: check the brain` means the brain IS armed but the row still says `armed`: check the brain state first, then the row, before any other write.

3. **Check the restored state.** `completed` is not the state check. Compare counts: the cutover runbook records the counts before the bookmark, and they must match after the restore. Then ask the owner's MCP server to `search` for a term written after the bookmark and expect no sources, and for a term written before it and expect the source back.
   If it fails: counts or a term written after the bookmark still answer means the restore did not apply; do not write anything else, and check the directory row in `brain_recovery_events` for the restore before retrying.

## What the directory records

- `requestedBy` is a label you choose for the person running the command, not an identity. The operator token is shared, so the directory cannot prove who sent the request; it only records the label written in the body.
- An `armed` row means the restore was started and the brain was not yet confirmed. Do not treat it as done; read the brain state, then the row, and settle it by hand only after the state is known.

## Limits

- The bookmark is valid for 30 days. An older bookmark is refused by Cloudflare.
- A restore is per owner. Other owners' brains are untouched.
- The live check `tools/e2e/src/brain-recovery.live.test.ts` runs this flow against production with a dedicated test owner, never a real owner's account. It is skipped unless `AKASHA_LIVE_ORIGIN`, `AKASHA_LIVE_OWNER_TOKEN`, `AKASHA_LIVE_OPERATOR_TOKEN` and `AKASHA_LIVE_OWNER_ID` are set; run it by hand with `pnpm --filter @akasha/e2e test:live` after a deploy.
