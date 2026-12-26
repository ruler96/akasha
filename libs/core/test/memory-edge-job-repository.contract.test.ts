import { describe, expect, it } from 'vitest';
import { JOB_INITIAL_ATTEMPTS } from '../src/constants';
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
  it('commits an enqueue operation with other writes and reverts it when the commit fails', async () => {
    const repository = memoryEdgeJobRepository();
    await memoryUnitOfWork().commit({
      operations: [
        repository.enqueueOperation({
          sourceId: 'source-a',
          contentSha256: 'a'.repeat(64),
          promptVersion: 'v1',
          model: 'm',
          attempts: JOB_INITIAL_ATTEMPTS,
          at: '2026-12-20T10:00:00.000Z',
        }),
      ],
    });
    expect(await repository.queuedKeys({ model: 'm' })).toEqual([{ sourceId: 'source-a', contentSha256: expect.any(String) }]);
  });
});
