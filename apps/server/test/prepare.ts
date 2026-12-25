import { applyTestDatabaseMigrations, testEnvironment } from './adapters/test-worker';
import { beforeEach } from 'vitest';
import { withBrain } from './adapters/brain';
import { createOwner, setPrimaryOwner } from './owners';
import { seedBrain } from './seed';

beforeEach(async () => {
  await applyTestDatabaseMigrations(testEnvironment.DIRECTORY, testEnvironment.TEST_MIGRATIONS);
  const owner = await createOwner();
  await withBrain({ owner, work: (database) => seedBrain({ database }) });
  setPrimaryOwner({ owner });
});
