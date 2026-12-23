import type { ChunkJudgmentRepository } from '@akasha/core';
import { describe } from 'vitest';
import { runChunkJudgmentRepositoryContract } from '../../core/test/contract/chunk-judgment-repository-contract';
import { databaseWithBox, seedSource } from './edge-job-fixture';
import { sqlChunkJudgmentRepository, sqlUnitOfWork } from '../src';

describe('sqlChunkJudgmentRepository', () => {
  runChunkJudgmentRepositoryContract({
    createFixture: async () => {
      const database = await databaseWithBox();
      const repository: ChunkJudgmentRepository = sqlChunkJudgmentRepository({ database });
      return {
        repository,
        unitOfWork: sqlUnitOfWork({ database }),
        seedSource: ({ sourceId }) => seedSource({ database, sourceId }),
      };
    },
  });
});
