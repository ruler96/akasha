import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'smol-toml';
import { HTTP_SERVICE_UNAVAILABLE_STATUS_CODE, HTTP_TOO_MANY_REQUESTS_STATUS_CODE } from '@akasha/core';
import { DIRECTORY_PREFIX, RATE_LIMIT_WINDOWS_SPANNED, SERVER_ORIGIN, SERVER_WRANGLER_CONFIG, TOKEN_LIMITER_NAME } from './constants';
import { migrateDatabase, AiMode, startServer } from './server';
import type { RunningServer } from './types/server.types';

const TOKEN_ROUTE = '/token';
const SERVER_LOG_TAIL_LINES = 60;
type WranglerRatelimit = { name: string; simple: { limit: number } };
const JUNK_FORM = 'grant_type=refresh_token&refresh_token=junk';

type Attempt = { status: number; startedAt: string; finishedAt: string };

async function tokenRequestsPerWindow(): Promise<number> {
  const config = parse(await readFile(SERVER_WRANGLER_CONFIG, 'utf8')) as { ratelimits: WranglerRatelimit[] };
  const tokenLimiter = config.ratelimits.find((binding) => binding.name === TOKEN_LIMITER_NAME);
  if (tokenLimiter === undefined) throw new Error(`${TOKEN_LIMITER_NAME} has no ratelimits entry in the server wrangler.toml`);
  return tokenLimiter.simple.limit;
}

const FLOOD_ATTEMPTS = RATE_LIMIT_WINDOWS_SPANNED * (await tokenRequestsPerWindow()) + 1;

let directory: string;
let server: RunningServer;

async function diagnosisOf({ attempts, logPath }: { attempts: Attempt[]; logPath: string }): Promise<string> {
  const serverLog = await readFile(logPath, 'utf8');
  const requestLines = attempts.map(({ status, startedAt, finishedAt }) => `${startedAt} -> ${finishedAt} ${status}`);
  const logTail = serverLog.split('\n').slice(-SERVER_LOG_TAIL_LINES);
  return [...requestLines, `server log tail (${logPath}):`, ...logTail].join('\n');
}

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
    const attempts = await Promise.all(
      Array.from({ length: FLOOD_ATTEMPTS }, async () => {
        const startedAt = new Date().toISOString();
        const response = await fetch(`${SERVER_ORIGIN}${TOKEN_ROUTE}`, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': '198.51.100.20' },
          body: JUNK_FORM,
        });
        return { status: response.status, startedAt, finishedAt: new Date().toISOString() };
      }),
    );
    const statuses = attempts.map(({ status }) => status);
    const diagnosis = await diagnosisOf({ attempts, logPath: server.logPath });
    expect(statuses, diagnosis).toContain(HTTP_TOO_MANY_REQUESTS_STATUS_CODE);
    expect(statuses, diagnosis).not.toContain(HTTP_SERVICE_UNAVAILABLE_STATUS_CODE);
  });
});
