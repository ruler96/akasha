import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

const WORKERS_COMPATIBILITY_DATE = '2026-01-01';

export default defineConfig({
  plugins: [
    cloudflareTest({
      main: './test/worker-entry.ts',
      miniflare: { compatibilityDate: WORKERS_COMPATIBILITY_DATE },
    }),
  ],
  test: { include: ['src/**/*.test.ts', 'test/**/*.test.ts'] },
});
