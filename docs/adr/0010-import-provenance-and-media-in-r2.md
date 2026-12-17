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

- A replay from an export is lossless for sources, people, facts, dates, commitments, relationships and media. It does not carry entity kinds other than person, identity links, superseded history, the original `occurred_at` (it becomes `original_date`), and texts are stored as non-blank trimmed lines, so a hash can differ for texts with blank lines or leading spaces.
- `forget` deletes the link rows, not the R2 object; an unreferenced object stays until the owner removes it.
- The cost estimate uses 3.5 characters per token, the core constant, which is more cautious than 4.
- The binding needs the bucket created once by the owner before a deploy.

## Evidence

Tests: idempotency and supersede, the restricted-box spy (it fails when the guard is removed), batch partial failure, bulk accept scope, media hash mismatch, non-owner refusal, another owner's hash unreadable, export to import to export equality, CLI dry run, resume and cost cap.

## Revisit when

An owner needs object lifecycle (garbage collection of unreferenced media), files above 100 MiB, or media readable by a non-owner role.
