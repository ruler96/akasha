# 0026. Dense images are read in overlapping bands when one answer is cut

- Status: Accepted; amends [ADR 0015](0015-media-text-extraction-as-durable-jobs.md): a vision answer cut at its completion limit is no longer retried as it stands
- Date: 2026-12-18
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [ADR 0015](0015-media-text-extraction-as-durable-jobs.md), [ADR 0018](0018-server-prepares-media-in-a-container.md), [ADR 0021](0021-media-container-trusts-no-bytes.md), [ADR 0024](0024-media-container-moves-to-the-durable-object-scheduling-policy.md)

## Context

The owner's rule is that every input must be indexable and searchable. In the production backfill of about one thousand media, nine PNG and JPEG images ended `failed` with "Vision answer was cut at the completion limit". A dense page transcribes to more text than the vision call can return in `max_completion_tokens` (4096). [ADR 0015](0015-media-text-extraction-as-durable-jobs.md) treated that cut as transient, so the job retried the same call with the same image and cut again until it gave up. A retry of an identical request cannot succeed.

## Decision

A cut answer splits the image, it is not retried. When the vision call of an image job stops at its limit (`finish_reason` `length`), the runner asks the media container to cut the image into `MEDIA_VISION_TILE_COUNT` (3) horizontal bands. Each band shares 10% of its height with its neighbours. The bands are read in parallel with the same vision port, and their texts are joined in order. At each seam the join finds the longest block of at least two identical lines that ends near the end of the previous band and starts near the start of the next (within ten lines of each). Only that shared block is dropped from the next band, because the previous band already holds it. Lines the next band adds above the block are kept, blank ones excepted, and so are the previous band's own trailing lines.

- The cut is a typed error, `VisionTruncatedError`, not a `TransientExtractionError`. It is raised on the first call, so tiling happens in the same job attempt and does not count an attempt.
- The container cuts with ImageMagick (`magick identify` then `magick -crop`), in a synchronous `POST /tiles` route that works on the original already uploaded for the job. The bands are read from the container and never stored as media, so they add no rows, renditions or sources.
- The server cleans the container before and after tiling, so a failed run leaves no state behind.
- Without the container binding there is no tiler: the cut answer fails the job at once with its reason, as a non-transient failure.
- A band that is cut too fails the job with the same reason. Tiling is not applied again.
- `max_completion_tokens` stays at 4096. Raising it would make each cut cost more output, and the band split reads the same image with bounded output per call.

## Alternatives considered

| Option | Pros | Cons | Why not |
| ---- | ---- | ---- | ---- |
| Raise `max_completion_tokens` | One call, no container work | Output cost grows with the page; the limit still cuts a denser page | Cost grows with the density of the page |
| Retry the same call | No new code | Same input, same cut; the job fails after five attempts | Cannot succeed; this is the bug |
| Tile in the Worker with a pure-JS image decoder | No container round trip | A new dependency that decodes and re-encodes images in the Durable Object's memory | Owner rule: image tools live in the container ([ADR 0021](0021-media-container-trusts-no-bytes.md)) |
| Store each band as a media rendition with its own job | Reuses the rendition path of [ADR 0018](0018-server-prepares-media-in-a-container.md) | Creates sources' worth of rows and jobs for one image, and splits its text into separate blocks | The owner asked for one joined text per image |
| Ask the vision model to describe rows of the page | No container work | The model cannot address pixels, so the rows are guessed | Not a reliable split |

## Consequences

- An image that the vision model cannot read in three bands still fails with its reason; a fourth level of splitting is not built.
- The join matches lines exactly. The model transcribes the same overlap line with different words in two calls, so a seam is dropped only when both bands read it identically. The real run kept a handful of repeated lines at the two seams. A duplicate line is harmless for search; a fuzzy match could drop a neighbouring line of a similar form, so the rule errs towards keeping text.
- The vision model adds commentary lines to a band ("A imagem mostra uma lista..."). The prompt is unchanged here; the joined text keeps them, and a prompt change is a separate decision.
- Each tiled image costs one vision call per band plus one call for the whole image. A dense image costs about four calls instead of one failed call.
- Container cold starts are paid by the tiling request, as they are by preparation.

## Evidence

- Tests: `libs/core/src/media-tiling.test.ts` (joining, tiling, no second tiling, no tiler), `libs/media-preparer/src/media-tiler.test.ts` (band geometry and the crop commands), `apps/media-container/src/adapters/media-service.test.ts` (the `/tiles` route, 409 before upload, 422 with the reason), `apps/server/test/media-extraction.test.ts` (dense image end to end with a fake port).
- Real model, synthetic data, personal account, through `wrangler dev` with the remote AI binding. A 1600x2600 PNG with 120 lines finished with `stop` on one call, 114 lines transcribed: no cut at this density. A 1600x4200 PNG with 200 lines was cut at the completion limit (`VisionTruncatedError`), was cut into three bands, and each band was read with `stop` (65, 69 and 66 lines). The joined text had 192 lines and 4 model calls. The probe and its fixtures were kept outside the repo.

## Revisit when

- A dense image still cut in its bands is seen in the backfill; then a second level of tiling or a higher band count is decided here.
- Workers AI raises the completion limit of the vision model, which would make the band count cheaper to keep.
