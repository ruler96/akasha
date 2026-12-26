import { defineConfig } from 'vitest/config';

const TEST_TIMEOUT_MILLISECONDS = 120 * 1000;
const HOOK_TIMEOUT_MILLISECONDS = 180 * 1000;

export default defineConfig({
  test: {
    include: ['src/**/*.e2e.test.ts'],
    setupFiles: ['./src/e2e-ports.ts'],
    testTimeout: TEST_TIMEOUT_MILLISECONDS,
    hookTimeout: HOOK_TIMEOUT_MILLISECONDS,
    fileParallelism: false,
  },
});
