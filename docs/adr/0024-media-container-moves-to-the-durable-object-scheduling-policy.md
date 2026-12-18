# 0024. The media container moves to the Durable Object scheduling policy in a replacement application

- Status: Accepted; amends [ADR 0018](0018-server-prepares-media-in-a-container.md) (the class, the instance cap)
- Date: 2026-12-18
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [ADR 0018](0018-server-prepares-media-in-a-container.md), [ADR 0021](0021-media-container-trusts-no-bytes.md), Cloudflare Containers docs (migrate to the Durable Object scheduling policy, scheduling policy, limits)

## Context

Wrangler 4.175 warns `DEPRECATED: Legacy container scheduling` on every deploy: the `MediaPreparationContainer` application uses the `default` scheduling policy. The policy of an existing application cannot change, so the warning cannot be removed in `wrangler.toml` alone. A `default` application also cannot be moved to `durable_object` in place, and the new policy has no `max_instances`.

## Decision

- A new SQLite Durable Object class `MediaPreparationDurableContainer` (migration `v3`) owns the preparations. It is attached to a new Container application with `scheduling_policy = "durable_object"`, its image from `images.base` and the instance size passed to `ctx.container.start()` (`standard-1`, no internet access), as before.
- The `MEDIA_PREPARER` binding points to the new class. This is the cut-over. No state is copied: the preparation state lives in each owner's brain (`media_preparations`), so a preparation in flight finds no container on the new class, its status poll answers 404, and the runner uploads and starts it again there. A test proves this.
- The old application entry is removed from configuration in the same change, which clears the warning. The old class stays exported as an empty class and in the migrations until a later migration tag deletes it with `deleted_classes`. Its application is deleted by the operator with `wrangler containers delete` in that later step; until then its instances stop after their inactivity timeout.
- The new application has no platform-level instance cap. The replacement bounds concurrency per owner instead: an owner's brain starts at most `MEDIA_PREPARATION_CONCURRENCY_PER_OWNER` (2) preparations at once. A new preparation that would exceed it stays pending and is rescheduled for the poll interval. Invite-only use keeps owners few, so the bound bounds the bill. There is no global counter across owners. Only a preparation that still has a pending job counts, so forgetting a source releases its slot.
- The runner did not serialize preparations before this change: its drain loop advances every due job, so one owner could hold as many containers as it had originals. The gate is the start of a preparation's first upload, and the test `keeps at most the concurrency limit of preparations running for one owner` proves it.

## Alternatives considered

| Option | Pros | Cons | Why not |
| ------ | ---- | ---- | ------- |
| `unsafe.scheduling_policy` on the existing entry | Keeps the application | Hides the warning and keeps the deprecated policy | Not the migration the platform documents |
| Change the policy of the existing entry | One edit | The policy cannot change after creation; the deploy fails with the new Worker live | Platform forbids it |
| Reuse the existing class with a new application | Keeps the class name | Each Durable Object namespace attaches to one application | Platform forbids it |
| Copy the in-flight containers to the new class | No retry | Containers and their disks do not transfer | Not possible; the runner already retries lost containers |

## Consequences

- The deploy runbook has the one-time follow-up: delete the old application and then the class, in a separate change. Until then a revert to the old entry re-attaches to the old application, which still exists.
- The media container's documented instance cap changes from ten across the application to two per owner.
- Owner deletion destroys the instances of the new class only. The old application's instances are removed by `wrangler containers delete` before the follow-up, or stop after their inactivity timeout.

## Evidence

- `wrangler deploy --dry-run --env production` with the Docker shim on the path: before the change the warning appears; after the change it does not.
- The drift guard keeps the test, e2e and local copies equal to production.
- A test moves an in-flight preparation from the old fake container to the replacement and finishes it there.
- A test proves that a third original waits while two run for one owner and starts when a slot frees.
- A test proves a forgotten source releases its slot, so a waiting original starts.

## Revisit when

- Owners are no longer few, or the per-owner bound is too low for a real backlog: add a shared counter across owners.
- The follow-up deletes the old class and application.
