import { defineConfig } from 'vitest/config';

const LIVE_TEST_TIMEOUT_MILLISECONDS = 60 * 1000;

export default defineConfig({
  test: {
    include: ['src/**/*.live.test.ts'],
    testTimeout: LIVE_TEST_TIMEOUT_MILLISECONDS,
    fileParallelism: false,
  },
});
