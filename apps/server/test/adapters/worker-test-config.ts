import { fileURLToPath } from 'node:url';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { answerFakeVerifier } from './verifier-fake';

const MIGRATIONS_PATH = fileURLToPath(new URL('../../migrations', import.meta.url));

export async function workerTestPluginsOf() {
  return [
    cloudflareTest({
      wrangler: { configPath: './wrangler.test.toml' },
      main: './test/adapters/worker-entry.ts',
      remoteBindings: false,
      miniflare: {
        bindings: {
          TYPESAFE_API_KEY: 'test-key',
          OPERATOR_TOKEN: 'test-operator-token',
          TEST_MIGRATIONS: await readD1Migrations(MIGRATIONS_PATH),
        },
        outboundService: answerFakeVerifier,
      },
    }),
  ];
}
