import { applyD1Migrations, env } from 'cloudflare:test';
import { beforeEach } from 'vitest';
import { clearDatabase, seedDatabase } from './seed';

beforeEach(async () => {
  await applyD1Migrations(env.DATABASE, env.TEST_MIGRATIONS);
  await clearDatabase({ database: env.DATABASE });
  await seedDatabase({ database: env.DATABASE });
});
