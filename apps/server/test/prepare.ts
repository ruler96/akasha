import { beforeEach } from 'vitest';
import { applyDirectoryMigrations } from './adapters/directory-migrations';
import { withBrain } from './adapters/brain';
import { createOwner, setPrimaryOwner } from './owners';
import { seedBrain } from './seed';

beforeEach(async () => {
  await applyDirectoryMigrations();
  const owner = await createOwner();
  await withBrain({ owner, work: (database) => seedBrain({ database }) });
  setPrimaryOwner({ owner });
});
