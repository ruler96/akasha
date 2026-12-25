import { applyD1Migrations, env } from 'cloudflare:test';

export async function applyDirectoryMigrations(): Promise<void> {
  await applyD1Migrations(env.DIRECTORY, env.TEST_MIGRATIONS);
}
