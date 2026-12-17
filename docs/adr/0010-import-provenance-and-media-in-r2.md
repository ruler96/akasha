# 0010. Import with provenance, and media in R2

- Status: Accepted
- Date: 2026-12-17
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [ADR 0008](0008-boxes-and-relationships-inside-one-owner.md), the import rules in `docs/features/scopes-and-relationships/README.md`, the export in `docs/connect-your-ai.md`

## Context

An owner has thousands of notes, files and photos elsewhere and needs them in akasha once, without duplicates, with the date they really have, and with a way back to the original. `remember` takes one item per call from a client AI, has no external identifier, cannot set an original date and cannot hold binary files. The export already writes every raw record, so a restore from it must be possible too.

## Decision

- Sources gain `original_date`, `external_reference` (at most 200 characters, unique per box among current versions) and keep `ingested_at` as the moment of insertion. This is Durable Object schema version 4, appended to `SCHEMA_MIGRATIONS`. No directory (D1) migration is needed.
- The owner-only tool `import_sources` takes up to 50 items and 768 KiB per call and runs each item through the same intake as `remember` (`source-intake.ts`). The importer's classification counts as the client classification and the keyword floor still applies. One failing item never aborts the batch; each item answers `created`, `skipped`, `superseded` or `error` with a reason.
- Idempotency: the same reference with the same text hash is skipped. The same reference with a new hash creates a new version; the old source keeps its row, gets `superseded_by`, and its still-proposed facts and relationships are rejected. Accepted facts stay.
- Jev verification runs only when the box is not restricted and the item asks for it (`verify`). A restricted box never reaches the verifier. The same guard now applies to `remember`, which used to verify restricted boxes too.
- The owner-only tool `accept_facts` accepts proposed facts and relationships in bulk by `sourceIds` (at most 50) or by `externalReferencePrefix`, with a dry run, and writes one audit row per source. `submit_enrichment` also takes relationships.
- Media lives in R2, bucket `akasha-media`, binding `MEDIA`, key `owners/<ownerId>/media/<sha256>`. The owner id comes only from the verified token, so no request can name another owner's key. Two tables link it: `media` (sha256, mime, size) and `source_media` (source, sha256).
- The routes are `PUT` and `GET /mcp/media/<sha256>` through the OAuth provider, owner role only, rate limited like `/mcp`. They sit under `/mcp` because the provider only protects the resource path or its descendants. `PUT` needs a content length, caps at 100 MiB, streams into R2 with the declared sha256 and refuses a mismatch with 422. `GET` answers with `attachment`, a sandboxing CSP and `no-store`.
- Media of a restricted box stays reachable by the owner only, as everything else is: there is no non-owner path to the routes.
- The export lists `source_media` records, and `akasha export --with-media` downloads and re-verifies each file. `akasha import --plan` and `akasha import --from-export` send batches, upload media first, keep a resume file (mode 600) and stop on a 401 asking for a fresh token. A cost cap refuses a plan whose Jev estimate is above `--max-verify-usd`.

## Alternatives considered

| Option | Pros | Cons | Why not |
| ------ | ---- | ---- | ------- |
| Keep media in the owner's own storage, store only hash and reference | No new binding | Files drift or vanish; no restore | The owner asked for the files to live with the brain |
| Store blobs in the Durable Object | One store | Row size limits, cost, large exports | R2 streams and is cheaper |
| Route at `/media/<sha>` | Short | The OAuth provider refuses routes outside the resource | Moved under `/mcp` |
| A second importer path beside `remember` | Simpler per tool | Two classifiers, two guards | One intake keeps the floor and the guard in one place |

## Consequences

- A replay of an export through `import_sources` is lossless for sources, people, facts, dates, commitments, relationships and media. It does not carry entity kinds other than person, identity links, superseded history, the original `occurred_at` (it becomes `original_date`), and texts are stored as non-blank trimmed lines, so a hash can differ for texts with blank lines or leading spaces. The amendment below replaces it as the way to restore.
- `forget` deletes the link rows, not the R2 object; an unreferenced object stays until the owner removes it.
- The cost estimate uses 3.5 characters per token, the core constant, which is more cautious than 4.
- The binding needs the bucket created once by the owner before a deploy.

## Evidence

Tests: idempotency and supersede, the restricted-box spy (it fails when the guard is removed), batch partial failure, bulk accept scope, media hash mismatch, non-owner refusal, another owner's hash unreadable, export to import to export equality, CLI dry run, resume and cost cap.

## Revisit when

An owner needs object lifecycle (garbage collection of unreferenced media), files above 100 MiB, or media readable by a non-owner role.

## Amendment 2026-12-17: restore is not an intake

The consequence above that a replay cannot carry entity kinds, identity links, superseded history and `occurred_at` made an export unable to restore a brain, and the owner makes akasha the source of truth. A restore therefore stops going through `import_sources`.

- The owner-only tool `restore_records` takes up to 200 exported records and 768 KiB per call, plus `isLastBatch`. It writes every column of every exported record kind verbatim: boxes (restriction, archive and names), sources with all versions, supersede links, queue state and text, evidence of every kind, entities with their kind, aliases, identity links, facts of every status with validity and supersession, relationships with label and validity, commitments with status, and the media pointers. It does not classify, apply the keyword floor, call Jev or write an intake audit row; it is a restore, not an intake.
- It writes only into an empty brain: the first call is refused when the brain already has sources. Later calls are accepted while the restore session is open and the session closes on `isLastBatch`, so a finished brain refuses another restore.
- Source ids are kept as exported, since they are random UUIDs that links outside akasha may hold. Integer ids (boxes, entities, evidence, facts, relationships, commitments) are remapped through `restore_map`, so references stay consistent across batches; the default boxes are updated in place by slug. A fact that points to a superseding fact sent in a later batch waits in `restore_pending`, and closing the restore with one still waiting is refused. Both tables and the session row are DO schema version 5 and are empty outside a restore.
- A record is validated with a strict schema: an unknown field or enum value refuses the batch, so a new exported column cannot be dropped silently. A batch that points to a record not restored yet is refused whole. The search index is rebuilt for excerpts and facts.
- `akasha import --from-export` orders records so that what is referenced comes first (box, source, entity, evidence, alias, identity link, fact, relationship, commitment, source media), sends them with `restore_records`, uploads the media in the export first and says how many media files the export lacked. `--plan` stays on `import_sources`.
- Evidence: a Durable Object test seeds every record kind and field, exports, restores into a fresh brain and exports again; the records are equal after replacing only the remapped integer ids and their references by their order, and the exact list of those fields is asserted. The same test against the old replay path restores 49 of 71 records.

## Amendment 2026-12-17: large media, boxes file, floor handling and a quieter CLI

Importing the owner's real archive showed five gaps; none changes the intake or the storage model.

- **Multipart media.** Files above the 100 MiB single `PUT` go through R2 multipart under the same owner-only, unrestricted-owner checks and the same per-owner rate limit as `/mcp`: `POST /mcp/media/<sha256>/uploads` (content type of the file) returns an `uploadId`; `PUT .../uploads/<uploadId>/<partNumber>` stores one part (declared length required, at most 50 MiB, part numbers 1 to 103); `POST .../uploads/<uploadId>/complete` with `{ parts: [{ partNumber, etag }] }` assembles the object, streams it through a SHA-256 `DigestStream` and deletes it on a mismatch (422) or above the 5 GiB total cap (413) before registering the media; `DELETE .../uploads/<uploadId>` aborts. The upload id is resumed only under the key of the owner of the token, so another owner's id is not found. The CLI uses multipart above the single-PUT cap, sends parts in order and keeps the upload id and the stored parts in its state file, so an interrupted upload continues with the next part.
- **Duplicate media in one item** broke the `source_media` primary key; the import schema now deduplicates the sha256 list and the CLI does the same before sending.
- **Boxes file.** `akasha import --plan <plan> --boxes <boxes.json>` takes an array of `{ slug, name, domain, sensitivity, restricted, description }` and creates the missing boxes with `create_box` before the items. A box that exists with another domain, sensitivity or restriction is reported and left unchanged.
- **Floor above the box.** `import_sources` results carry `suggestedBox` (the slug of the visible, non-restricted box that fits, or null) next to the prose reason. `--on-floor-above-box=suggested` (the default) resends such an item to that box, reports the move and records it in the state file; `=fail` keeps the refusal. The sensitivity of a stored source is still never lowered.
- **Untrusted wrapper and CLI robustness.** `export_records` now answers inside the untrusted-content wrapper like every other reader and the CLI unwraps it. The CLI waits out HTTP 429 by `Retry-After` (seconds or date) or a bounded exponential backoff with jitter, bounds its OAuth and protocol requests below the session lock's stale window, and keeps a per-holder token in the lock file so a holder that outlived a takeover never removes its successor's lock. `AKASHA_URL` takes the origin or the `/mcp` address.
- Evidence: `apps/server/test/media-multipart.test.ts`, `apps/server/test/media.test.ts`, `apps/server/test/import-sources.test.ts`, `tools/cli/src/import-command.test.ts`, `retry-fetcher.test.ts`, `session-lock.test.ts`, `request-timeout.test.ts`, `session.test.ts`.

## Amendment 2026-12-17: multipart uploads are assembled under a staging key

A multipart upload used to be assembled under the media key and deleted on a digest mismatch, so a failed upload with the same sha256 destroyed an already verified object. It now lives under `owners/<owner>/staging/<sha256>` from creation to completion; `complete` hashes it there and only a matching object is copied to the media key, after which the staging object is deleted. A mismatch or an oversize upload deletes the staging object only.

- Evidence: `apps/server/test/media-multipart.test.ts` (a verified object at the sha256 key survives a failed multipart with the same sha256 and no staging object remains).
