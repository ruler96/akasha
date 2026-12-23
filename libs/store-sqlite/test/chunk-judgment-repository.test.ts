import type { ChunkJudgmentRepository } from '@akasha/core';
import { beforeEach, describe } from 'vitest';
import { describeChunkJudgmentRepositoryContract } from '../../core/test/contract/chunk-judgment-repository-contract';
import { databaseWithBox, seedSource } from './edge-job-fixture';
import { sqlChunkJudgmentRepository } from '../src';

describe('sqlChunkJudgmentRepository', () => {
  let repository: ChunkJudgmentRepository;

  beforeEach(async () => {
    const database = await databaseWithBox();
    await seedSource({ database, sourceId: 'source-a' });
    await seedSource({ database, sourceId: 'source-b' });
    repository = sqlChunkJudgmentRepository({ database });
  });

  describeChunkJudgmentRepositoryContract({ repositoryOf: () => repository });
});
