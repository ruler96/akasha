import { memoryChunkJudgmentRepository } from '../src/memory-chunk-judgment-repository';
import { memoryUnitOfWork } from '../src/unit-of-work';
import { runChunkJudgmentRepositoryContract } from './contract/chunk-judgment-repository-contract';

runChunkJudgmentRepositoryContract({
  createFixture: async () => ({
    repository: memoryChunkJudgmentRepository(),
    unitOfWork: memoryUnitOfWork(),
    seedSource: async () => undefined,
  }),
});
