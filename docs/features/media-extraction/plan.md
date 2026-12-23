# Media text extraction — plan

Status of each step is tracked by the commit history of `feat/media-extraction`.

- [x] Core port, routing, limits and backoff (`libs/core/src/media-extraction.ts`)
- [x] Schema version 8 with `media_jobs` and backfill (`libs/core/src/media-jobs-schema.ts`)
- [x] Job statements and extracted-text statements (`media-job-statements.ts`, `media-text-statements.ts`)
- [x] Workers AI adapters and classification (`apps/server/src/adapters/workers-ai-extractor-adapter.ts`)
- [x] Time-boxed runner with retry, quota reschedule and Jev port (`apps/server/src/media-extraction-runner.ts`)
- [x] BrainStore alarm and scheduling port; ingest and `attach_media` link jobs
- [x] Owner tools `attach_media` and `extraction_status`
- [x] Move and forget coverage
- [x] Export and restore of `media_job` records
- [x] Measured limits and shared constants in `libs/core/src/constants.ts`

| Failure mode | Breaks | Signal | Back out |
| ------------ | ------ | ------ | -------- |
| Migration on a large brain | wake time of the owner's object | slow first request after deploy | the migration only inserts rows; drop `media_jobs` and the schema version falls behind, so roll back the code instead |
| Alarm never drains | extraction stalls | `extraction_status` pending count does not fall | disable scheduling; jobs stay pending and harmless |
| Jev outage | verification stalls | verified count does not grow | none needed; `verify_sources` re-runs the full text later |
