# Test the CLI in bare containers

Runs the akasha command line the way a stranger would: the built bundle installed in a bare image (no Keychain, no media tools unless the row says so, no locale, a non-root user, a read-only root filesystem, a small `/tmp`). The fake rows talk to a fake server on a network with no route out; the real rows talk to `wrangler dev --local` on this machine through a forwarder container, with a throwaway local database and no Cloudflare credentials. The matrix is listed in `tools/cli/docker/run-matrix.ts`; the rows and their meaning are in [ADR 0017](../adr/0017-cli-behaviour-in-bare-containers.md).

1. **Check the machine.** Run `docker version --format '{{.Server.Version}}'` and `openssl version` from the repository root.
   Expected: a Docker server version (23 or later) and an OpenSSL version are printed.
   If it fails: start Docker Desktop, or install OpenSSL, then repeat this step. Docker older than 23 has no `docker build --load`, which wrangler uses to build the media container for the `real` group; route `docker build` to `docker buildx build` with a shim on `PATH` for that run, and do not commit the shim.

2. **Install the dependencies.** Run `pnpm install --frozen-lockfile`.
   Expected: the install finishes without a lockfile error.
   If it fails: a lockfile error means the checkout is not the one that was cloned; restore `pnpm-lock.yaml` with `git checkout -- pnpm-lock.yaml`.

3. **Run the whole matrix.** Run `pnpm --filter @akasha/cli test:docker`. The first run pulls the base images and installs ffmpeg and poppler in the tools rows, so it takes several minutes; later runs reuse the images.
   Expected: a table with one row per image, each with `PASS` in the verdict column, then the exit status is 0.
   Requirements: Docker 23 or later (or the buildx shim above), OpenSSL, Node 24 and the repository dependencies. Ports 8787 and 8790 on this machine must be free. The `real` group runs against a local `wrangler dev` with the media container enabled: the matrix writes `apps/server/wrangler.matrix.toml` from `wrangler.toml` with `enable_containers = true` and deletes it when the run ends, so `wrangler.toml` itself stays unchanged. No Cloudflare login is needed; the AI binding fails locally and the extraction checks expect that.
   If it fails: the `Failures:` list under the table names the image, the group and the check, with the stderr or stdout that the check saw. The full results are in `tools/cli/docker/.build/matrix-results.json`. Run one row with `pnpm --filter @akasha/cli test:docker node-22-slim` (any row label works) to repeat it quickly.

4. **Run the rows a change can break.** After a change to the CLI, run: `pnpm --filter @akasha/cli test:docker node-22-slim` and `pnpm --filter @akasha/cli test:docker node-24-slim+tools`.
   Expected: both rows print `PASS`.
   If it fails: fix the cause in the CLI, add a unit test in `tools/cli/src` that fails without the fix, then run this step again.

The runner removes its sidecar and forwarder containers, its internal network and its throwaway database when it finishes, including when a row fails. Nothing here touches Cloudflare, the production server or the owner's files: every fixture is synthetic and written inside the container or under `tools/cli/docker/.build/`.
