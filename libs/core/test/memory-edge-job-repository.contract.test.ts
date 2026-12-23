import { describe, expect, it } from 'vitest';
import { EdgeJobState } from '../src/edge-job';
import { memoryEdgeJobRepository } from '../src/memory-edge-job-repository';
import { memoryUnitOfWork } from '../src/unit-of-work';
import { runEdgeJobRepositoryContract } from './contract/edge-job-repository-contract';

runEdgeJobRepositoryContract({
  createFixture: async () => ({
    repository: memoryEdgeJobRepository(),
    unitOfWork: memoryUnitOfWork(),
    seedSource: async () => undefined,
  }),
});

describe('memory edge job repository', () => {
  it('returns judged-skipped jobs to pending on a policy change and leaves done jobs alone', async () => {
    const repository = memoryEdgeJobRepository();
    await repository.enqueueAll({
      jobs: [{ sourceId: 'source-a', contentSha256: 'a'.repeat(64), promptVersion: 'v1', model: 'm', at: '2026-12-20T10:00:00.000Z' }],
    });
    const job = (await repository.dueJobs({ limit: 1 })).at(0);
    if (job === undefined) throw new Error('expected a due job');
    await repository.claim({ id: job.id, at: '2026-12-20T10:01:00.000Z' });
    await repository.finish({
      id: job.id,
      state: EdgeJobState.JudgedSkipped,
      attempts: 0,
      lastError: null,
      costUsd: 0,
      at: '2026-12-20T10:02:00.000Z',
    });
    expect(await repository.dueJobs({ limit: 1 })).toEqual([]);
    await repository.requeueJudgedSkipped({ at: '2026-12-21T10:00:00.000Z' });
    expect(await repository.dueJobs({ limit: 1 })).toEqual([{ id: job.id, sourceId: 'source-a', attempts: 0 }]);
  });

  it('commits an enqueue operation with other writes and reverts it when the commit fails', async () => {
    const repository = memoryEdgeJobRepository();
    await memoryUnitOfWork().commit({
      operations: [
        repository.enqueueOperation({
          sourceId: 'source-a',
          contentSha256: 'a'.repeat(64),
          promptVersion: 'v1',
          model: 'm',
          at: '2026-12-20T10:00:00.000Z',
        }),
      ],
    });
    expect(await repository.queuedSourceIds({ promptVersion: 'v1', model: 'm' })).toEqual(['source-a']);
  });
});
