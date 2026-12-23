import { memoryChunkJudgmentRepository } from '../src/memory-chunk-judgment-repository';
import { memoryUnitOfWork } from '../src/unit-of-work';
import { describeChunkJudgmentRepositoryContract, type ChunkJudgmentFixture } from './contract/chunk-judgment-repository-contract';
import { beforeEach } from 'vitest';

let fixture: ChunkJudgmentFixture;

beforeEach(() => {
  fixture = { repository: memoryChunkJudgmentRepository(), unitOfWork: memoryUnitOfWork() };
});

describeChunkJudgmentRepositoryContract({ fixtureOf: () => fixture });
