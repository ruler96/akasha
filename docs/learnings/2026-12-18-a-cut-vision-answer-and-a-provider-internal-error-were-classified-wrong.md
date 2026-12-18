# A vision answer cut at its limit was retried as transient, and an internal provider error failed at once

- Date: 2026-12-18
- Inspired by: nine failed images in the production backfill, with "Vision answer was cut at the completion limit" and "8005: Internal server error"
- Revisited: 2026-12-18 - first recorded

## Signal

Nine PNG and JPEG images ended `failed`. Two reasons. The cut answer retried the same call and cut again until it gave up. The 8005 error failed on its first attempt, with no retry.

## Cause

The classifier decided by the kind of error, not by whether a retry could change the outcome. A `length` finish reason was mapped to a transient error, so the retry sent the identical image to the identical call. The transient pattern listed rate limits and timeouts but not the provider's internal error code, so 8005 was not transient.

## Do

- A failure that a retry cannot change is not transient: raise a typed error that the runner answers with a different action (here, reading the image in bands), not a retry.
- Match provider failures by the provider's own code and text, and test the reason string as well as the class.
- Model-produced text can differ in wording between two calls over the same region. A seam between two reads can only be matched exactly; a fuzzy match can drop a real neighbouring line, so keep the exact rule and accept a duplicate.

## Anchor

- `libs/core/src/media-tiling.ts` (`extractWithTilesOf`, `joinBandTextsOf`)
- `apps/server/src/media-extractors.ts` (`classifyAiError`, the `length` branch of `imageText`)
- `apps/server/src/constants.ts` (`MEDIA_TRANSIENT_ERROR_PATTERN`)
- [ADR 0026](../adr/0026-dense-images-are-read-in-overlapping-bands.md), [ADR 0027](../adr/0027-transient-provider-errors-retry-with-jitter-and-the-owner-can-rerun-failures.md)
