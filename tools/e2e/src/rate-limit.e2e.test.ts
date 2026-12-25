import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DIRECTORY_PREFIX, RATE_LIMIT_WINDOWS_SPANNED, SERVER_ORIGIN, SERVER_WRANGLER_CONFIG, TOKEN_LIMITER_PATTERN } from './constants';
import { migrateDatabase, AiMode, startServer, type RunningServer } from './server';

const TOKEN_ROUTE = '/token';
async function tokenRequestsPerWindow(): Promise<number> {
  const config = await readFile(SERVER_WRANGLER_CONFIG, 'utf8');
  const match = TOKEN_LIMITER_PATTERN.exec(config);
  if (match === null) throw new Error('TOKEN_LIMITER has no simple limit in the server wrangler.toml');
  return Number(match[1]);
}

const FLOOD_ATTEMPTS = RATE_LIMIT_WINDOWS_SPANNED * (await tokenRequestsPerWindow()) + 1;
const STATUS_TOO_MANY_REQUESTS = 429;
const STATUS_SERVICE_UNAVAILABLE = 503;
const JUNK_FORM = 'grant_type=refresh_token&refresh_token=junk';

let directory: string;
let server: RunningServer;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), DIRECTORY_PREFIX));
  migrateDatabase({ directory });
  server = await startServer({ directory, ai: AiMode.Local });
}, 300_000);

afterAll(async () => {
  await server?.stop();
  await rm(directory, { recursive: true, force: true });
});

describe('the token route under a real rate limiter', () => {
  it('answers 429 once the limit is reached, and never 503 while the limiter works', async () => {
    const statuses = await Promise.all(
      Array.from({ length: FLOOD_ATTEMPTS }, async () => {
        const response = await fetch(`${SERVER_ORIGIN}${TOKEN_ROUTE}`, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': '198.51.100.20' },
          body: JUNK_FORM,
        });
        return response.status;
      }),
    );
    expect(statuses).toContain(STATUS_TOO_MANY_REQUESTS);
    expect(statuses).not.toContain(STATUS_SERVICE_UNAVAILABLE);
  });
});
