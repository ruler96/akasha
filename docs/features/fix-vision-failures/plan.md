# Plan: vision failures

Each step is ticked by the developer that owns it, with the commit that completes it. Files are the owned paths of the step.

- [x] Red tests for tiling, retry-failed, 8005 and jitter (commit `cfd1562`)
- [x] Core: `VisionTruncatedError`, `MediaTiler`, band joining and `extractWithTilesOf`
- [x] Core: retry-failed statements and the `extraction_retry_failed` tool name
- [x] Preparer: `tileBandsOf` and `createMediaTiler` (magick identify and crop)
- [x] Container: `POST /tiles` route, `createMediaService` takes a tiler
- [x] Server: `tile` on the preparation port and adapter, `mediaTilerOf`, runner wiring, jitter, 8005 pattern, owner retry tool
- [x] CLI: `--retry-failed` and its usage line
- [x] ADRs 0025 and 0026, amendment of 0015, index rows
- [ ] Real vision run through `wrangler dev` with the remote AI binding (synthetic dense image, US$0.05 budget)
- [ ] `bash scripts/verify.sh` and `pnpm docs:check` green on the final commit
- [ ] Fresh reviewer and security-reviewer on the final diff; findings fixed red first
- [ ] PR opened and CI green on the final head

## Failure modes

| Step | What breaks | Concrete signal | How to back out |
| ---- | ----------- | --------------- | --------------- |
| Tiling | Container cannot crop a band | `422` with the magick reason on the job's `last_error` | The job is `failed` with the reason; re-run after the cause is fixed |
| Tiling | Bands read a line twice at the seam | Duplicate line in the stored text | Harmless; raise the minimum shared lines if it is common |
| Joining | Two different lines equal at the seam | A real line dropped | Bounded by the two-line minimum; revisit with the real backfill |
| Retry | Jitter pushes a retry past the owner's expectation | `next_attempt_at` up to ten seconds later | Lower `MEDIA_JOB_BACKOFF_JITTER_MAX_MILLISECONDS` |
| Retry tool | Count and update disagree under concurrency | `retried` differs from the rows re-run | Idempotent: a second run re-runs the rest |
