import { fileURLToPath } from 'node:url';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';
import { answerFakeTypeSafe } from './test/typesafe-fake';

const MIGRATIONS_PATH = fileURLToPath(new URL('./migrations', import.meta.url));
const TEST_MAX_WORKERS = 2;
const SQL_ERROR_CAUSE_EXPOSED = 'true';

export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: './wrangler.test.toml' },
      main: './test/worker-entry.ts',
      remoteBindings: false,
      miniflare: {
        bindings: {
          TYPESAFE_API_KEY: 'test-key',
          EXPOSE_SQL_ERROR_CAUSE: SQL_ERROR_CAUSE_EXPOSED,
          OPERATOR_TOKEN: 'test-operator-token',
          TEST_MIGRATIONS: await readD1Migrations(MIGRATIONS_PATH),
        },
        outboundService: answerFakeTypeSafe,
      },
    }),
  ],
  test: {
    setupFiles: ['test/prepare.ts'],
    include: ['test/**/*.test.ts'],
    maxWorkers: TEST_MAX_WORKERS,
  },
}));
