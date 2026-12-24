# Cut over to the unified tables

The production cut-over from the per-box tables to the unified tables (`entities_unified`, `entity_names`, `facts_unified`, `edges_unified`, `commitments_unified`, `evidence_unified`). A person or the lead runs it after the cut-over pull request is merged and the [Deploy](deploy.md) gate is green. Agents never run this runbook. Every remote command names `--env production`, and the deploy steps are those of [Deploy](deploy.md), not repeated here.

The checks read counts through the owner's MCP tools only (`export_records`, `status`, `edge_extraction_backlog`, `search`). No ad hoc SQL against production. Counts are taken before the deploy and compared after it; the numbers are written in the report, never the content.

1. **Take the bookmark.** Create a Durable Object bookmark of the owner's brain before the deploy, using the route that the point-in-time recovery pull request adds (track-x). This step cannot run until that pull request is merged; until then, do not start the cut-over.
   Expected: the route returns a bookmark id for each owner brain; write it down, it is the rollback target.
   If it fails: a missing route means the recovery pull request is not merged; stop. Do not deploy without a bookmark.

2. **Record the counts before the deploy.** Through the owner session, call `export_records` with `{"limit": 1}`. Its first page carries `counts` for every record kind. Write down `entity`, `entity_name`, `edge`, `fact`, `commitment`, `evidence`, `source`, `box`, and `alias`.
   Expected: `counts` is present and numeric for each kind.
   If it fails: a missing `counts` means the first page was not requested; call again without a cursor.

3. **Record the ignored edges.** Through the owner session, call `edge_extraction_backlog` with `{"limit": 1}`. Write down the `byJudgedKind` count for the `edge` judgment with visibility `ignored`.
   Expected: a number for each judged kind.
   If it fails: a tool error means the connection is not an owner connection; use the owner session.

4. **Apply the migrations and deploy.** Follow [Deploy](deploy.md) steps 1 to 6 as written: check the gate, check who you are, note the live version, apply `migrate:remote`, deploy, check the live server. Keep the version id from step 3 of that runbook; it is the code rollback target.
   Expected: the deploy ends with a Current Version ID, and the live checks answer `200` and `401`.
   If it fails: follow the failure path of that runbook. If a migration fails, the database is unchanged; stop.

5. **Record the counts after the deploy.** Repeat step 2 and step 3 with the same owner session, once the live checks pass.
   Expected: the cut-over is a move, not a change of data, so every count from step 2 is equal, and every `ignored` count from step 3 is equal.
   If it fails: any difference is a rollback, see step 8.

6. **Check the counts that must hold after the move.** From the step 5 export counts:
   - `entity_name` is at least `entity` (each entity has at least one name row).
   - `entity` after the move equals `entity` before the move, from step 2.
   - `edge`, `fact` and `commitment` equal the values before the move.
   Expected: all three hold.
   If it fails: a violated relation is a rollback, see step 8.

7. **Run the privacy smoke check.** The smoke check is one connection limited to a test box, through the owner session.
   - Ask the owner for approval first: this creates a test box and one synthetic note in production. Use only fictional names.
   - Create a test box with `create_box` named `cutover-check` (domain `mind`, sensitivity `public`) and remember one synthetic note in it with `remember`, the text `Cutover check: fictional person Ana Teste.`
   - Create a connection limited to that box with `set_connection_boxes` (mode `selected`, the test box). Through that connection, call `search` for `Ana Teste`.
   Expected: the search finds the test box and only the test box; `export_records` on that connection is refused with the selection message.
   - Then archive the test box with `archive_box`, from the owner session, and check that `status` no longer lists it as visible.
   If it fails: a result from any box other than the test box is a leak; go to step 8 at once and tell the owner.

8. **Roll back when any check fails.** A count that differs from step 2 or step 3, a violated relation in step 6, or a leak in step 7 means rollback.
   - Restore the bookmark from step 1 with the route of the recovery pull request, then roll back the code with `wrangler rollback <version id> --env production` using the id from step 4, and repeat step 4's live checks.
   Expected: the owner session reads the same counts as step 2 and step 3, and the live checks answer as before.
   If it fails: stop and tell the owner. Restoring data is the owner's decision.
