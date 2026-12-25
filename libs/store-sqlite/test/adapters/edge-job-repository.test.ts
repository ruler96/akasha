import type { EdgeJobRepository } from '@akasha/core';
import { describe } from 'vitest';
import { runEdgeJobRepositoryContract } from '../../../core/test/contract/edge-job-repository-contract';
import { databaseWithBox, seedSource } from './edge-job-fixture';
import { sqlEdgeJobRepository, sqlUnitOfWork } from '../../src';

describe('sqlEdgeJobRepository', () => {
  runEdgeJobRepositoryContract({
    createFixture: async () => {
      const database = await databaseWithBox();
      const repository: EdgeJobRepository = sqlEdgeJobRepository({ database });
      return { repository, unitOfWork: sqlUnitOfWork({ database }), seedSource: ({ sourceId }) => seedSource({ database, sourceId }) };
    },
  });
});
