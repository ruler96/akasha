import { expect, it } from 'vitest';
import { EdgeJobState } from '../../src/edge-job';
import { EdgeRejectionReason } from '../../src/edge-extractor-port';
import { ungroundedClientJobPolicyOf } from '../../src/graph-state-rules';
import type { EdgeJobRepository } from '../../src/edge-job-repository-port';
import type { DueEdgeJob, NewEdgeJob } from '../../src/types/edge-job-repository.types';
import type { UnitOfWork } from '../../src/types/unit-of-work.types';

export type EdgeJobRepositoryFixture = {
  repository: EdgeJobRepository;
  unitOfWork: UnitOfWork;
  seedSource: ({ sourceId }: { sourceId: string }) => Promise<void>;
};

const PROMPT_VERSION = 'contract-prompt';
const MODEL = 'contract-model';
const AT = '2026-12-20T10:00:00.000Z';
const LATER = '2026-12-20T11:00:00.000Z';
const FIRST_SOURCE = 'source-first';
const SECOND_SOURCE = 'source-second';
const NO_JOB_MESSAGE = 'Expected a due edge job';
const CONTENT = 'a'.repeat(64);
const PAID_JOB_COST_USD = 0.5;
const GROWN_CONTENT = 'b'.repeat(64);
const LEASE_ID = 'lease-contract';

function jobOf({
  sourceId,
  contentSha256 = CONTENT,
  promptVersion = PROMPT_VERSION,
  model = MODEL,
}: Partial<NewEdgeJob> & { sourceId: string }): NewEdgeJob {
  return { sourceId, contentSha256, promptVersion, model, at: AT };
}

function onlyJobOf(jobs: DueEdgeJob[]): DueEdgeJob {
  const [job] = jobs;
  if (job === undefined) throw new Error(NO_JOB_MESSAGE);
  return job;
}

async function seededFixture(createFixture: () => Promise<EdgeJobRepositoryFixture>): Promise<EdgeJobRepositoryFixture> {
  const fixture = await createFixture();
  await fixture.seedSource({ sourceId: FIRST_SOURCE });
  await fixture.seedSource({ sourceId: SECOND_SOURCE });
  return fixture;
}

export function runEdgeJobRepositoryContract({ createFixture }: { createFixture: () => Promise<EdgeJobRepositoryFixture> }): void {
  it('stores the jobs and lists the queued keys of the model, whatever prompt version queued them', async () => {
    const { repository } = await seededFixture(createFixture);
    await repository.enqueueAll({ jobs: [jobOf({ sourceId: FIRST_SOURCE }), jobOf({ sourceId: SECOND_SOURCE, promptVersion: 'other' })] });
    expect(await repository.queuedKeys({ model: MODEL })).toEqual([
      { sourceId: FIRST_SOURCE, contentSha256: CONTENT },
      { sourceId: SECOND_SOURCE, contentSha256: CONTENT },
    ]);
  });

  it('enqueues one job per source, content, prompt version and model, however often it is asked', async () => {
    const { repository } = await seededFixture(createFixture);
    await repository.enqueueAll({ jobs: [jobOf({ sourceId: FIRST_SOURCE })] });
    await repository.enqueueAll({ jobs: [jobOf({ sourceId: FIRST_SOURCE })] });
    expect(await repository.countByState()).toEqual([{ state: EdgeJobState.Pending, count: 1 }]);
  });

  it('enqueues a new job when the same source gets new content, and keeps the job of the old content', async () => {
    const { repository } = await seededFixture(createFixture);
    await repository.enqueueAll({ jobs: [jobOf({ sourceId: FIRST_SOURCE })] });
    await repository.enqueueAll({ jobs: [jobOf({ sourceId: FIRST_SOURCE, contentSha256: GROWN_CONTENT })] });
    expect(await repository.countByState()).toEqual([{ state: EdgeJobState.Pending, count: 2 }]);
    expect(await repository.queuedKeys({ model: MODEL })).toEqual([
      { sourceId: FIRST_SOURCE, contentSha256: CONTENT },
      { sourceId: FIRST_SOURCE, contentSha256: GROWN_CONTENT },
    ]);
  });

  it('hands out pending jobs oldest first, up to the limit, and skips the ones already claimed', async () => {
    const { repository } = await seededFixture(createFixture);
    await repository.enqueueAll({ jobs: [jobOf({ sourceId: FIRST_SOURCE }), jobOf({ sourceId: SECOND_SOURCE })] });
    const dueJobs = await repository.dueJobs({ limit: 2 });
    expect(dueJobs.map(({ sourceId }) => sourceId)).toEqual([FIRST_SOURCE, SECOND_SOURCE]);
    await repository.claim({ id: onlyJobOf(dueJobs).id, at: AT, promptVersion: PROMPT_VERSION, model: MODEL });
    expect((await repository.dueJobs({ limit: 2 })).map(({ sourceId }) => sourceId)).toEqual([SECOND_SOURCE]);
  });

  it('defers a job back to pending with its attempts and error, and finishes it with the cost', async () => {
    const { repository } = await seededFixture(createFixture);
    await repository.enqueueAll({ jobs: [jobOf({ sourceId: FIRST_SOURCE })] });
    const job = onlyJobOf(await repository.dueJobs({ limit: 1 }));
    await repository.claim({ id: job.id, at: AT, promptVersion: PROMPT_VERSION, model: MODEL });
    await repository.defer({ id: job.id, attempts: 1, lastError: 'busy', costUsd: 0, at: LATER });
    expect(await repository.dueJobs({ limit: 1 })).toEqual([
      { id: job.id, sourceId: FIRST_SOURCE, contentSha256: CONTENT, promptVersion: PROMPT_VERSION, model: MODEL, attempts: 1 },
    ]);
    await repository.claim({ id: job.id, at: LATER, promptVersion: PROMPT_VERSION, model: MODEL });
    await repository.finish({ id: job.id, state: EdgeJobState.Done, attempts: 1, lastError: null, costUsd: 0.25, at: LATER });
    expect(await repository.countByState()).toEqual([{ state: EdgeJobState.Done, count: 1 }]);
  });

  it('keeps judged-skipped jobs out of the due jobs until a policy change requeues them, and leaves done jobs alone', async () => {
    const { repository } = await seededFixture(createFixture);
    await repository.enqueueAll({ jobs: [jobOf({ sourceId: FIRST_SOURCE }), jobOf({ sourceId: SECOND_SOURCE })] });
    const skippedJob = onlyJobOf(await repository.dueJobs({ limit: 1 }));
    await repository.claim({ id: skippedJob.id, at: AT, promptVersion: PROMPT_VERSION, model: MODEL });
    await repository.finish({ id: skippedJob.id, state: EdgeJobState.JudgedSkipped, attempts: 0, lastError: null, costUsd: 0, at: LATER });
    const doneJob = onlyJobOf(await repository.dueJobs({ limit: 1 }));
    await repository.claim({ id: doneJob.id, at: AT, promptVersion: PROMPT_VERSION, model: MODEL });
    await repository.finish({ id: doneJob.id, state: EdgeJobState.Done, attempts: 0, lastError: null, costUsd: 0, at: LATER });
    expect(await repository.dueJobs({ limit: 2 })).toEqual([]);
    await repository.requeueJudgedSkipped({ at: LATER });
    expect(await repository.dueJobs({ limit: 2 })).toEqual([skippedJob]);
  });

  it('returns running jobs older than the stale mark to pending', async () => {
    const { repository } = await seededFixture(createFixture);
    await repository.enqueueAll({ jobs: [jobOf({ sourceId: FIRST_SOURCE })] });
    const job = onlyJobOf(await repository.dueJobs({ limit: 1 }));
    await repository.claim({ id: job.id, at: AT, promptVersion: PROMPT_VERSION, model: MODEL });
    await repository.resetStaleRunning({ staleBefore: LATER, at: LATER });
    expect(await repository.dueJobs({ limit: 1 })).toEqual([
      { id: job.id, sourceId: FIRST_SOURCE, contentSha256: CONTENT, promptVersion: PROMPT_VERSION, model: MODEL, attempts: 0 },
    ]);
  });

  it('requeues the transient failed jobs from their first attempt once, and keeps the invalid-response ones failed', async () => {
    const { repository } = await seededFixture(createFixture);
    await repository.enqueueAll({ jobs: [jobOf({ sourceId: FIRST_SOURCE }), jobOf({ sourceId: SECOND_SOURCE })] });
    const transientJob = onlyJobOf(await repository.dueJobs({ limit: 1 }));
    await repository.claim({ id: transientJob.id, at: AT, promptVersion: PROMPT_VERSION, model: MODEL });
    await repository.finish({ id: transientJob.id, state: EdgeJobState.Failed, attempts: 3, lastError: 'Timeout', costUsd: 0, at: LATER });
    const invalidJob = onlyJobOf(await repository.dueJobs({ limit: 1 }));
    await repository.claim({ id: invalidJob.id, at: AT, promptVersion: PROMPT_VERSION, model: MODEL });
    await repository.finish({
      id: invalidJob.id,
      state: EdgeJobState.Failed,
      attempts: 1,
      lastError: 'InvalidResponse:choices',
      costUsd: 0.02,
      at: LATER,
    });
    expect(await repository.countRequeueableFailed({ skippedReasonPrefix: 'InvalidResponse' })).toBe(1);
    await repository.requeueFailed({ at: LATER, skippedReasonPrefix: 'InvalidResponse', resetAttempts: 2 });
    await repository.requeueFailed({ at: LATER, skippedReasonPrefix: 'InvalidResponse', resetAttempts: 2 });
    expect(await repository.dueJobs({ limit: 2 })).toEqual([{ ...transientJob, attempts: 2 }]);
    expect(await repository.failures({ limit: 5 })).toEqual([{ sourceId: SECOND_SOURCE, lastError: 'InvalidResponse:choices' }]);
  });

  it('lists the failed jobs with their last error', async () => {
    const { repository } = await seededFixture(createFixture);
    await repository.enqueueAll({ jobs: [jobOf({ sourceId: FIRST_SOURCE })] });
    const job = onlyJobOf(await repository.dueJobs({ limit: 1 }));
    await repository.claim({ id: job.id, at: AT, promptVersion: PROMPT_VERSION, model: MODEL });
    await repository.finish({ id: job.id, state: EdgeJobState.Failed, attempts: 3, lastError: 'provider refused', costUsd: 0, at: LATER });
    expect(await repository.failures({ limit: 5 })).toEqual([{ sourceId: FIRST_SOURCE, lastError: 'provider refused' }]);
  });

  it('lists a source once when its latest done job ran under an older prompt version, and not once it is queued under the current one', async () => {
    const { repository } = await seededFixture(createFixture);
    await repository.enqueueAll({ jobs: [jobOf({ sourceId: FIRST_SOURCE, promptVersion: 'older' })] });
    const olderJobs = await repository.dueJobs({ limit: 10 });
    await olderJobs.reduce(async (previous, job) => {
      await previous;
      await repository.claim({ id: job.id, at: AT, promptVersion: job.promptVersion, model: job.model });
      await repository.finish({ id: job.id, state: EdgeJobState.Done, attempts: 0, lastError: null, costUsd: 0, at: LATER });
    }, Promise.resolve());
    const identity = { model: MODEL, promptVersion: PROMPT_VERSION };
    expect(await repository.rerunCandidates({ identity, limit: 10 })).toEqual([{ sourceId: FIRST_SOURCE, contentSha256: CONTENT }]);
    await repository.enqueueAll({ jobs: [jobOf({ sourceId: FIRST_SOURCE })] });
    expect(await repository.rerunCandidates({ identity, limit: 10 })).toEqual([]);
  });

  it('commits the enqueue operation with other writes and removes the jobs of a source with its delete operation', async () => {
    const { repository, unitOfWork } = await seededFixture(createFixture);
    await unitOfWork.commit({ operations: [repository.enqueueOperation(jobOf({ sourceId: FIRST_SOURCE }))] });
    expect(await repository.queuedKeys({ model: MODEL })).toEqual([{ sourceId: FIRST_SOURCE, contentSha256: CONTENT }]);
    await unitOfWork.commit({ operations: [repository.deleteForSourceOperation({ sourceId: FIRST_SOURCE })] });
    expect(await repository.queuedKeys({ model: MODEL })).toEqual([]);
  });

  it('replaces the count of a reason on a job when it is written again, and counts across jobs', async () => {
    const { repository, unitOfWork } = await seededFixture(createFixture);
    await repository.enqueueAll({ jobs: [jobOf({ sourceId: FIRST_SOURCE }), jobOf({ sourceId: SECOND_SOURCE })] });
    const [firstJob, secondJob] = await repository.dueJobs({ limit: 2 });
    if (firstJob === undefined || secondJob === undefined) throw new Error(NO_JOB_MESSAGE);
    await unitOfWork.commit({
      operations: [
        repository.rejectionOperation({ edgeJobId: firstJob.id, rejection: { reason: EdgeRejectionReason.Evidence, count: 3 } }),
        repository.rejectionOperation({ edgeJobId: secondJob.id, rejection: { reason: EdgeRejectionReason.Ungrounded, count: 4 } }),
      ],
    });
    await unitOfWork.commit({
      operations: [
        repository.rejectionOperation({ edgeJobId: firstJob.id, rejection: { reason: EdgeRejectionReason.Evidence, count: 2 } }),
      ],
    });
    expect(await repository.rejectionCountsByReason()).toEqual([
      { reason: EdgeRejectionReason.Evidence, count: 2 },
      { reason: EdgeRejectionReason.Ungrounded, count: 4 },
    ]);
  });

  it('lists the failed jobs of an identity, and requeues one from its first attempt', async () => {
    const { repository, unitOfWork } = await seededFixture(createFixture);
    await repository.enqueueAll({ jobs: [jobOf({ sourceId: FIRST_SOURCE })] });
    const [job] = await repository.dueJobs({ limit: 1 });
    if (job === undefined) throw new Error(NO_JOB_MESSAGE);
    await repository.claim({ id: job.id, at: AT, promptVersion: PROMPT_VERSION, model: MODEL });
    await repository.finish({ id: job.id, state: EdgeJobState.Failed, attempts: 3, lastError: 'Unavailable', costUsd: 0.5, at: LATER });
    const identity = { model: MODEL, promptVersion: PROMPT_VERSION };
    expect(await repository.failedCandidates({ identity, limit: 10 })).toEqual([{ sourceId: FIRST_SOURCE, contentSha256: CONTENT }]);
    await unitOfWork.commit({
      operations: [
        repository.requeueFailedJobOperation({
          sourceId: FIRST_SOURCE,
          contentSha256: CONTENT,
          promptVersion: PROMPT_VERSION,
          model: MODEL,
          at: LATER,
          resetAttempts: 0,
        }),
      ],
    });
    expect(await repository.failedCandidates({ identity, limit: 10 })).toEqual([]);
    expect(await repository.dueJobs({ limit: 10 })).toEqual([
      { id: job.id, sourceId: FIRST_SOURCE, contentSha256: CONTENT, promptVersion: PROMPT_VERSION, model: MODEL, attempts: 0 },
    ]);
  });

  it('leases the oldest pending jobs under a lease id, and the due jobs leave them out', async () => {
    const { repository } = await seededFixture(createFixture);
    await repository.enqueueAll({ jobs: [jobOf({ sourceId: FIRST_SOURCE }), jobOf({ sourceId: SECOND_SOURCE })] });
    const leased = await repository.leaseDue({ limit: 1, leaseId: LEASE_ID, at: AT });
    expect(leased).toEqual([expect.objectContaining({ sourceId: FIRST_SOURCE, leaseId: LEASE_ID, leasedAt: AT })]);
    expect((await repository.dueJobs({ limit: 10 })).map((job) => job.sourceId)).toEqual([SECOND_SOURCE]);
  });

  it('reads a leased job with its lease, and nothing once the job is finished', async () => {
    const { repository } = await seededFixture(createFixture);
    await repository.enqueueAll({ jobs: [jobOf({ sourceId: FIRST_SOURCE })] });
    const [leased] = await repository.leaseDue({ limit: 1, leaseId: LEASE_ID, at: AT });
    if (leased === undefined) throw new Error(NO_JOB_MESSAGE);
    expect(await repository.leasedJob({ id: leased.id })).toEqual(expect.objectContaining({ id: leased.id, leaseId: LEASE_ID }));
    await repository.finish({ id: leased.id, state: EdgeJobState.Done, attempts: 0, lastError: null, costUsd: 0, at: LATER });
    expect(await repository.leasedJob({ id: leased.id })).toBeNull();
  });

  it('releases a lease back to the queue', async () => {
    const { repository } = await seededFixture(createFixture);
    await repository.enqueueAll({ jobs: [jobOf({ sourceId: FIRST_SOURCE })] });
    const [leased] = await repository.leaseDue({ limit: 1, leaseId: LEASE_ID, at: AT });
    if (leased === undefined) throw new Error(NO_JOB_MESSAGE);
    await repository.releaseLease({ id: leased.id, at: LATER });
    expect(await repository.leasedJob({ id: leased.id })).toBeNull();
    expect((await repository.dueJobs({ limit: 10 })).map((job) => job.id)).toEqual([leased.id]);
  });

  it('returns a leased job to the queue with no lease when the stale reset runs past its lease', async () => {
    const { repository } = await seededFixture(createFixture);
    await repository.enqueueAll({ jobs: [jobOf({ sourceId: FIRST_SOURCE })] });
    const [leased] = await repository.leaseDue({ limit: 1, leaseId: LEASE_ID, at: AT });
    if (leased === undefined) throw new Error(NO_JOB_MESSAGE);
    await repository.resetStaleRunning({ staleBefore: LATER, at: LATER });
    expect(await repository.leasedJob({ id: leased.id })).toBeNull();
    expect((await repository.dueJobs({ limit: 10 })).map((job) => job.id)).toEqual([leased.id]);
  });

  it('finishes a leased job in the same commit as its other writes, and clears the lease', async () => {
    const { repository, unitOfWork } = await seededFixture(createFixture);
    await repository.enqueueAll({ jobs: [jobOf({ sourceId: FIRST_SOURCE })] });
    const [leased] = await repository.leaseDue({ limit: 1, leaseId: LEASE_ID, at: AT });
    if (leased === undefined) throw new Error(NO_JOB_MESSAGE);
    await unitOfWork.commit({
      operations: [
        repository.finishOperation({ id: leased.id, state: EdgeJobState.Done, attempts: 0, lastError: null, costUsd: 0, at: LATER }),
      ],
    });
    expect(await repository.leasedJob({ id: leased.id })).toBeNull();
    expect(await repository.countByState()).toEqual([{ state: EdgeJobState.Done, count: 1 }]);
  });

  it('lists the finished jobs with no cost and only ungrounded rejections, and requeues them once deleted', async () => {
    const { repository, unitOfWork } = await seededFixture(createFixture);
    await repository.enqueueAll({ jobs: [jobOf({ sourceId: FIRST_SOURCE }), jobOf({ sourceId: SECOND_SOURCE })] });
    const leased = await repository.leaseDue({ limit: 2, leaseId: LEASE_ID, at: AT });
    const ungroundedJob = leased.find((job) => job.sourceId === FIRST_SOURCE);
    if (ungroundedJob === undefined) throw new Error(NO_JOB_MESSAGE);
    await unitOfWork.commit({
      operations: [
        repository.rejectionOperation({ edgeJobId: ungroundedJob.id, rejection: { reason: EdgeRejectionReason.Ungrounded, count: 6 } }),
        ...leased.map((job) =>
          repository.finishOperation({ id: job.id, state: EdgeJobState.Done, attempts: 0, lastError: null, costUsd: 0, at: LATER }),
        ),
      ],
    });
    const identity = { model: MODEL, promptVersion: PROMPT_VERSION };
    expect(await repository.ungroundedClientCandidates({ identity, policy: ungroundedClientJobPolicyOf(), limit: 10 })).toEqual([
      { id: ungroundedJob.id, sourceId: FIRST_SOURCE, contentSha256: CONTENT },
    ]);
    await unitOfWork.commit({
      operations: [
        repository.deleteJobOperation({ id: ungroundedJob.id }),
        repository.enqueueOperation(jobOf({ sourceId: FIRST_SOURCE, at: LATER })),
      ],
    });
    expect(await repository.ungroundedClientCandidates({ identity, policy: ungroundedClientJobPolicyOf(), limit: 10 })).toEqual([]);
    expect((await repository.dueJobs({ limit: 10 })).map((job) => job.sourceId)).toEqual([FIRST_SOURCE]);
  });

  it('matches the finished ungrounded jobs on the cost of the policy', async () => {
    const { repository, unitOfWork } = await seededFixture(createFixture);
    await repository.enqueueAll({ jobs: [jobOf({ sourceId: FIRST_SOURCE }), jobOf({ sourceId: SECOND_SOURCE })] });
    const leased = await repository.leaseDue({ limit: 2, leaseId: LEASE_ID, at: AT });
    const paidJob = leased.find((job) => job.sourceId === FIRST_SOURCE);
    const freeJob = leased.find((job) => job.sourceId === SECOND_SOURCE);
    if (paidJob === undefined || freeJob === undefined) throw new Error(NO_JOB_MESSAGE);
    await unitOfWork.commit({
      operations: [
        repository.rejectionOperation({ edgeJobId: paidJob.id, rejection: { reason: EdgeRejectionReason.Ungrounded, count: 6 } }),
        repository.rejectionOperation({ edgeJobId: freeJob.id, rejection: { reason: EdgeRejectionReason.Ungrounded, count: 6 } }),
        repository.finishOperation({
          id: paidJob.id,
          state: EdgeJobState.Done,
          attempts: 0,
          lastError: null,
          costUsd: PAID_JOB_COST_USD,
          at: LATER,
        }),
        repository.finishOperation({ id: freeJob.id, state: EdgeJobState.Done, attempts: 0, lastError: null, costUsd: 0, at: LATER }),
      ],
    });
    const identity = { model: MODEL, promptVersion: PROMPT_VERSION };
    const policy = ungroundedClientJobPolicyOf();
    expect(await repository.ungroundedClientCandidates({ identity, policy, limit: 10 })).toEqual([
      { id: freeJob.id, sourceId: SECOND_SOURCE, contentSha256: CONTENT },
    ]);
    expect(await repository.ungroundedClientCandidates({ identity, policy: { ...policy, costUsd: PAID_JOB_COST_USD }, limit: 10 })).toEqual(
      [{ id: paidJob.id, sourceId: FIRST_SOURCE, contentSha256: CONTENT }],
    );
  });
}
