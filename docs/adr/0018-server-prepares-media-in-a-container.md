# 0018. The server prepares media in a Cloudflare container; the CLI uploads originals

- Status: Accepted; hardened by [ADR 0021](0021-media-container-trusts-no-bytes.md)
- Date: 2026-12-18
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [ADR 0015](0015-media-text-extraction-as-durable-jobs.md), [ADR 0016](0016-cli-renditions-are-made-locally-and-attached.md), [ADR 0004](0004-one-durable-object-sqlite-database-per-owner.md), [ADR 0010](0010-import-provenance-and-media-in-r2.md), Cloudflare Containers docs (Durable Object container API, instance types, limits)

## Context

ADR 0016 moved video, long audio, scanned PDFs, HEIC/TIFF and oversized images into renditions made by the CLI. Any other client (a plugin, claude.ai) then got nothing for those inputs: the server cannot cut a container, read a screen recording's audio, render PDF pages or downscale an image with the tools it has in a Worker. The owner's rule is that every input is searchable whichever client sends it.

## Decision

- The server prepares renditions in a Cloudflare container. The shell preparer moved into `libs/media-preparer` (`@akasha/media-preparer`), a Node-only package shared by the CLI and the container service (`apps/media-container`). It has two image adapters: `sips` on macOS and ImageMagick in the container.
- Each original is prepared by one Durable Object of class `MediaPreparationContainer`, which runs the container with the Durable Object container API (`this.ctx.container`). Its instance name is `<ownerId>:<originalSha256>`, so no container is shared across owners. Instance type `standard-1`, at most ten instances at once, inactivity timeout set in code.
- The original is uploaded in parts of 32 MiB read from R2 by range, because a container request body is limited to 100 MiB. A part is buffered only while it is sent. The container writes it to its ephemeral disk at the given offset, runs the preparer, and serves the renditions back. Renditions are small by construction and are buffered one at a time.
- A preparation is a resumable state machine in the owner's Durable Object alarm (`media_preparations`): upload, start, poll, store, render the sources. A container that lost its state (404 or idle) is uploaded again. Transient failures retry with the same backoff and attempt bound as extraction jobs. No tool call waits on it.
- Renditions are registered as ordinary media in R2 under their own sha256, linked to each source that carries the original (`media_renditions`), and enqueued as extraction jobs. The original's job for each source becomes `rendered`, a new terminal status.
- An original is prepared once per owner. `attach_media` accepts an optional `renditionOf` per attachment: a client that rendered the original locally marks it rendered with the same relation, and the server never renders it again.
- A PDF whose extraction finds no text layer is queued for preparation when the server prepares media, instead of failing.
- Text in `text/html` and `application/xhtml+xml` is extracted in the Worker with `HTMLRewriter`, skipping script, style, noscript and template content, not with `toMarkdown` (3.9 MB took 222 s).
- `extraction_status` reports `preparesMedia`. The CLI uploads originals only when it is true, and prepares locally with `--prepare-locally` or when the server cannot prepare.
- The limits come from `@akasha/core` for the server and the CLI alike.

## Alternatives considered

| Option | Pros | Cons | Why not |
| ------ | ---- | ---- | ------- |
| Keep renditions on the CLI only | No new infrastructure | Clients that are not the CLI get nothing for those inputs | Owner rule: every input searchable from any client |
| Run ffmpeg in a Worker | One runtime | Workers have no ffmpeg or poppler and a small CPU budget | The runtime cannot run these tools |
| Use `@cloudflare/containers` | Higher-level wrapper | Deprecated; the Durable Object container API is current | Deprecated package |
| Send the whole original in one request | Simpler | A 420 MB video exceeds the 100 MiB request body limit | Parts of 32 MiB |
| Container pulls the original over a signed URL | No Worker bytes at all | R2 presigned URLs need R2 access keys that the Worker does not hold; a signed Worker route adds an unauthenticated download path | Parts keep the bytes inside the Worker-container call |
| One container per request, shared by owners | Fewer instances | Cross-owner disk sharing | Isolation comes first (ADR 0004) |

## Consequences

- Deploy needs the Workers Paid plan, Docker for the image build, and an API token with containers write permission. The image is built from `apps/media-container/Dockerfile` with that directory as the build context; `pnpm --filter @akasha/media-container build` must run first because the Dockerfile copies `dist/server.mjs`. The server's deploy script runs it.
- The instance disk must hold the original and its renditions: about twice the original's size. `standard-1` gives 8 GB, which covers the 420 MB class.
- Costs are per instance-second while preparing (memory and CPU) and per GB-second of disk, billed on the Workers Paid plan.
- `wrangler dev` runs containers with Docker. Docker 20.10 cannot build them (`--load`); the server's local development config keeps containers off (`[dev] enable_containers = false`), so the server's tests never build the image.
- The alarm builds its extractor from `env.AI` directly, so a server test that fires the alarm can reach the live Workers AI binding. `import-roundtrip.test.ts` does, and it failed once under full-suite load. Isolating the extractor behind an injected seam is a follow-up.

## Evidence

- Local end-to-end on synthetic fixtures against the container image (native arm64 build; 739 MB image on `node:24-trixie-slim`, ImageMagick 7 with HEIC): a 460 MB MP4 with speech and on-screen text gave 22 renditions in 5 s; a silent screen recording gave 8 keyframes in 2 s; an 8-page scanned PDF gave 8 page images in 20 s; a 25 MB PNG gave one JPEG of 11.4 MiB in 1 s; a HEIC gave one JPEG in 2 s; a 40-minute WAV gave 5 speech chunks in 5 s. Three videos at once each finished in about 9 s with nothing failed.
- Unit tests cover the HTTP service, the library's conversions and downscale, the CLI's originals-only path and fallback, the server's upload resumption, container restart, permanent and transient failure, owner-scoped instance names, rendition-once semantics and HTML extraction.

## Revisit when

- Deploy is verified: a real container round trip through the Durable Object, with the 420 MB original, and the Workers request limits measured.
- `wrangler dev` can run the container locally with a newer Docker; then add a server end-to-end test without the Workers AI binding.
- Workers AI costs or limits change, or the instance type cannot hold a larger original.
