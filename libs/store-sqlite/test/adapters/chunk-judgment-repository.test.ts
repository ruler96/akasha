import type { ChunkJudgmentFixture } from '../../../core/test/contract/chunk-judgment-repository-contract';
import { beforeEach, describe } from 'vitest';
import { describeChunkJudgmentRepositoryContract } from '../../../core/test/contract/chunk-judgment-repository-contract';
import { databaseWithBox, seedSource } from './edge-job-fixture';
import { sqlChunkJudgmentRepository, sqlUnitOfWork } from '../../src';

describe('sqlChunkJudgmentRepository', () => {
  let fixture: ChunkJudgmentFixture;

  beforeEach(async () => {
    const database = await databaseWithBox();
    await seedSource({ database, sourceId: 'source-a' });
    await seedSource({ database, sourceId: 'source-b' });
    fixture = { repository: sqlChunkJudgmentRepository({ database }), unitOfWork: sqlUnitOfWork({ database }) };
  });

  describeChunkJudgmentRepositoryContract({ fixtureOf: () => fixture });
});
