# Cut over to the unified tables

The production cut-over from the per-box tables to the unified tables (`entities_unified`, `entity_names`, `facts_unified`, `edges_unified`, `commitments_unified`, `evidence_unified`). A person or the lead runs it after the cut-over pull request is merged and the [Deploy](deploy.md) gate is green. Agents never run this runbook. Every remote command names `--env production`, and the deploy steps are those of [Deploy](deploy.md), not repeated here.

The cut-over has already happened: the drop of the legacy tables has been in production since the deploy of main at `097ab1b9` (2026-12-24). This runbook is kept as the record of that cut-over. `pnpm cutover:rehearse` stays as a regression test of the migration: its before-phase runs the last commit before the drop (`1ab95dbf^1`), so the legacy counts can still be read.

The checks read counts through the owner's MCP tools only (`export_records`, `status`, `edge_extraction_backlog`, `search`). No ad hoc SQL against production. Counts are taken before the deploy and compared after it; the numbers are written in the report, never the content.

1. **Take the bookmark.** Bookmark the owner's brain before the deploy with the operator route of [Brain point-in-time recovery](brain-point-in-time-recovery.md), step 1 of its bookmark section: `POST $ORIGIN/operator/brain-recovery` with `{"action":"bookmark","ownerId":"$OWNER_ID","reason":"before cut-over to the unified tables"}` and the operator token. This step cannot run until that runbook and its route are merged (pull request #342); until then, do not start the cut-over.
   Expected: `{"ownerId":"...","kind":"bookmark","bookmark":"..."}`. Write the bookmark down with the time; it is the rollback target, and it is valid for 30 days.
   If it fails: `404` with `owner_not_found` means the owner id is wrong; `401` means the operator token is not the Worker's `OPERATOR_TOKEN`. Stop and do not deploy without a bookmark.

2. **Record the counts before the deploy.** Through the owner session, call `export_records` with `{"limit": 1}`. Its first page carries `counts` for every record kind. Write down `entity`, `entity_name`, `entity_redirect`, `edge`, `merged_edge_archive`, `fact`, `commitment`, `evidence`, `source`, `box`, and `alias`.
   Expected: `counts` is present and numeric for each kind.
   If it fails: a missing `counts` means the first page was not requested; call again without a cursor.

3. **Record the ignored edges.** Through the owner session, call `edge_extraction_backlog` with `{"limit": 1}`. Write down the `byJudgedKind` count for the `edge` judgment with visibility `ignored`.
   Expected: a number for each judged kind.
   If it fails: a tool error means the connection is not an owner connection; use the owner session.
   Then, through the owner session, call `extraction_status` and write down `originsAcrossBoxes` and `edgesOwnedAcrossBoxes`: the origins whose source sits in another box than their edge, and the edges whose owner sits in another box. They are counts only.
   Expected: numbers; they are the legacy data the last migration regroups, and they may be above 0.

4. **Apply the migrations and deploy.** Follow [Deploy](deploy.md) steps 1 to 6 as written: check the gate, check who you are, note the live version, apply `migrate:remote`, deploy, check the live server. Keep the version id from step 3 of that runbook; it is the code rollback target.
   Expected: the deploy ends with a Current Version ID, and the live checks answer `200` and `401`.
   If it fails: follow the failure path of that runbook. If a migration fails, the database is unchanged; stop.

5. **Record the counts after the deploy.** Repeat step 2 and step 3 with the same owner session, once the live checks pass.
   Expected: the counts of step 2 and step 3 match the relations in step 7.
   If it fails: any violated relation is a rollback, see step 9.

6. **Accept the migration's proposals for an owner in automatic mode.** Through the owner session, call `brief` and check `relationshipReviewMode`. If it is `owner_reviews`, skip this step: the migration's proposals stay proposed for the owner. If it is `accept_automatically` (ADR 0042), call `set_relationship_review` with `{"mode":"accept_automatically"}`.
   Expected: the result carries `acceptedCount`, the number of proposals accepted now, and `mode` is `accept_automatically`. Report `acceptedCount` as the number of migration proposals accepted; they are marked not reviewed by the owner.
   It changes only the relationships still `proposed`; rejected and owner-accepted ones are not touched, and merge candidates stay proposed.
   If it fails: a tool error means the accept stopped part way; call `set_relationship_review` with the same mode again, it finishes the job (ADR 0042).

7. **Check the relations that must hold after the move.** From the counts before (step 2) and after (step 5):
   Let `redirects` be `entity_redirect` after minus `entity_redirect` before, the redirects the cut-over created, and `archived` be `merged_edge_archive` after minus before.
   - `entity` after equals `entity` before minus `redirects`. Every redirect, exact full name or old identity link, removes one entity from the count.
   - `entity_name` after equals `entity` before, one name per legacy entity.
   - `regrouped` is `edge` after plus `archived` minus `edge` before, the rows the last migration added to hold origins from another box. Expected: `regrouped` is between 0 and the cross-box count of step 3, so it is 0 when that count is 0.
   - No copy from another box carries the original's evidence or label: count the `edges_unified` rows that have another row with the same `from_entity_id`, `to_entity_id`, `relation` and `valid_from` in a different box where `evidence` or `label` is equal, and expect 0.
   - No origin crosses boxes after the deploy: call `extraction_status` again through the owner session and expect `originsAcrossBoxes` and `edgesOwnedAcrossBoxes` both 0.
   - `fact` and `commitment` after equal their values before.
   - The ignored-edge count of step 3 is equal before and after. Before the deploy it is computed from the judgments and the owner's ignored kinds; the same count is what `pnpm cutover:rehearse` prints on a local brain.
   Expected: all hold.
   If it fails: a violated relation is a rollback, see step 9.

8. **Run the privacy smoke check.** The smoke check is one connection limited to a test box, through the owner session.
   - Ask the owner for approval first: this creates a test box and one synthetic note in production. Use only fictional names.
   - Create a test box with `create_box` named `cutover-check` (domain `mind`, sensitivity `personal`; a `public` box is raised to `personal` when the note names a person, so use `personal` from the start) and remember one synthetic note in it with `remember`, the text `Cutover check: fictional person Ana Teste.`
   - Create a connection limited to that box with `set_connection_boxes` (mode `selected`, the test box). Through that connection, call `search` for `Ana Teste`.
   Expected: the search finds the test box and only the test box; `export_records` on that connection is refused with the selection message.
   - Then archive the test box with `archive_box`, from the owner session, and check that `list_boxes` through the connection of this step no longer lists it (an archived box is hidden from every role but the owner, ADR 0008; a selected connection does not discover it, ADR 0009). The owner's `list_boxes` still shows it with `archived: true`, and owner `search` still returns its sources by design: that is not a leak.
   If it fails: a result from any box other than the test box is a leak; go to step 9 at once and tell the owner.

9. **Roll back when any check fails.** A violated relation in step 7, an ignored-edge count that changed in step 3, or a leak in step 8 means rollback.
   - Restore the bookmark from step 1 with the restore section of [Brain point-in-time recovery](brain-point-in-time-recovery.md): `POST $ORIGIN/operator/brain-recovery` with `{"action":"restore","ownerId":"$OWNER_ID","bookmark":"<bookmark>","reason":"<why>","confirmation":"<bookmark>"}`. The restore discards every write after the bookmark, for this owner only, and the owner must be told before it runs.
   - Then roll back the code with `wrangler rollback <version id> --env production` using the id from step 4, and repeat step 4's live checks.
   Expected: the owner session reads the same counts as step 2 and step 3, and the live checks answer as before.
   If it fails: stop and tell the owner. Restoring data is the owner's decision.
