import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';
import { answerFakeTypeSafe } from './test/typesafe-fake';

const MIGRATIONS_PATH = fileURLToPath(new URL('./migrations', import.meta.url));
const GRAPH_MIGRATION_PATH = fileURLToPath(new URL('./migrations/0001_graph.sql', import.meta.url));
const SERVER_MIGRATION_PATH = fileURLToPath(new URL('./migrations/0002_server.sql', import.meta.url));

export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: './wrangler.toml' },
      miniflare: {
        bindings: {
          OWNER_SECRET: 'test-secret',
          TYPESAFE_API_KEY: 'test-key',
          JEV_LANGUAGE: 'pt-BR',
          TEST_MIGRATIONS: await readD1Migrations(MIGRATIONS_PATH),
          GRAPH_MIGRATION_TEXT: readFileSync(GRAPH_MIGRATION_PATH, 'utf8'),
          SERVER_MIGRATION_TEXT: readFileSync(SERVER_MIGRATION_PATH, 'utf8'),
        },
        outboundService: answerFakeTypeSafe,
      },
    }),
  ],
  test: {
    setupFiles: ['test/prepare.ts'],
    include: ['test/**/*.test.ts'],
  },
}));
