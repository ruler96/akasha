import { beforeEach } from 'vitest';
import { withBrain } from './brain';
import { createOwner, setPrimaryOwner } from './owners';
import { seedBrain } from './seed';
import { migrateDirectoryDatabase } from './adapters/runtime-harness';

beforeEach(async () => {
  await migrateDirectoryDatabase();
  const owner = await createOwner();
  await withBrain({ owner, work: (database) => seedBrain({ database }) });
  setPrimaryOwner({ owner });
});
