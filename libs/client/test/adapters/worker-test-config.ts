import { cloudflareTest } from '@cloudflare/vitest-plugin';

const WORKERS_COMPATIBILITY_DATE = '2026-01-01';

export function workerTestPluginsOf() {
  return [
    cloudflareTest({
      main: './test/worker-entry.ts',
      miniflare: { compatibilityDate: WORKERS_COMPATIBILITY_DATE },
    }),
  ];
}
