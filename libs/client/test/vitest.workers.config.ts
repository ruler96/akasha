import { defineConfig } from 'vitest/config';
import { workerTestPluginsOf } from './adapters/worker-test-config';

export default defineConfig({
  plugins: workerTestPluginsOf(),
  test: { include: ['src/**/*.test.ts', 'test/**/*.test.ts'] },
});
