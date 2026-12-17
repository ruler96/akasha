import { applyD1Migrations, env } from 'cloudflare:test';
import { beforeEach } from 'vitest';
import { withBrain } from './brain';
import { createOwner, setPrimaryOwner } from './owners';
import { seedBrain } from './seed';

beforeEach(async () => {
  await applyD1Migrations(env.DIRECTORY, env.TEST_MIGRATIONS);
  const owner = await createOwner();
  await withBrain({ owner, work: (database) => seedBrain({ database }) });
  setPrimaryOwner({ owner });
});
