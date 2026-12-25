import { defineConfig } from 'vitest/config';
import { workerTestPluginsOf } from './test/adapters/worker-test-config';

const TEST_MAX_WORKERS = 2;

export default defineConfig(async () => ({
  plugins: await workerTestPluginsOf(),
  test: {
    setupFiles: ['test/prepare.ts'],
    include: ['test/**/*.test.ts'],
    exclude: ['test/**/*.live.test.ts'],
    maxWorkers: TEST_MAX_WORKERS,
  },
}));
