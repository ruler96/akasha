import type { readD1Migrations } from '@cloudflare/vitest-plugin';

declare global {
  namespace Cloudflare {
    interface Env {
      TEST_MIGRATIONS: Awaited<ReturnType<typeof readD1Migrations>>;
    }
  }
}
