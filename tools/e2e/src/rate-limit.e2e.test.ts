import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DIRECTORY_PREFIX, SERVER_ORIGIN } from './constants';
import { migrateDatabase, AiMode, startServer, type RunningServer } from './server';
import { e2ePorts } from './e2e-ports';

const TOKEN_ROUTE = '/token';
const FLOOD_ATTEMPTS = 80;
const STATUS_TOO_MANY_REQUESTS = 429;
const STATUS_SERVICE_UNAVAILABLE = 503;
const JUNK_FORM = 'grant_type=refresh_token&refresh_token=junk';

let directory: string;
let server: RunningServer;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), DIRECTORY_PREFIX));
  migrateDatabase({ directory, ports: e2ePorts });
  server = await startServer({ directory, ai: AiMode.Local, ports: e2ePorts });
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
