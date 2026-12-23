import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentRole, ConnectionBoxMode, Domain, ImportOutcome, MediaType, Sensitivity, Tool } from '@akasha/core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { enrollPasskey, openBrowser, type SignedInBrowser } from './browser';
import { DIRECTORY_PREFIX } from './constants';
import { createInvite } from './invite';
import { contentOfCall } from './mcp-client';
import { connect, type Connection } from './oauth';
import { AiMode, migrateDatabase, startServer, type RunningServer } from './server';

const SEEDED_SOURCE_COUNT = 1200;
const SEED_PARAGRAPH_REPEATS = 870;
const SEED_BATCH_SIZE = 7;
const SEED_SENTENCE = 'Conversei com a Ana sobre o projeto da casa nova e ela vai revisar o orcamento na sexta-feira com o Pedro. ';
const SEED_ORIGINAL_DATE = '2026-03-04';
const SEED_MODEL = 'e2e';
const BACKLOG_LIMIT = 5;
const SEED_TIMEOUT_MILLISECONDS = 600 * 1000;
const SEED_RETRY_INTERVAL_MILLISECONDS = 5 * 1000;
const HOUSE = { slug: 'house', name: 'House', domain: Domain.Work, sensitivity: Sensitivity.Personal };

type BacklogOutcome = { enqueued: number; alreadyQueued: number; ineligible: number; remaining: number };

let directory: string;
let server: RunningServer;
let browser: SignedInBrowser;
let owner: Connection;

function seedItemOf({ index }: { index: number }): Record<string, string | string[]> {
  return {
    externalReference: `edge-backlog-${index}`,
    originalDate: SEED_ORIGINAL_DATE,
    box: HOUSE.slug,
    sourceType: MediaType.Note,
    title: `Nota ${index}`,
    text: `${String(index)} ${SEED_SENTENCE.repeat(SEED_PARAGRAPH_REPEATS)}`,
    model: SEED_MODEL,
    media: [],
  };
}

async function seedSources(): Promise<void> {
  const batchStarts = Array.from({ length: Math.ceil(SEEDED_SOURCE_COUNT / SEED_BATCH_SIZE) }, (_, batch) => batch * SEED_BATCH_SIZE);
  await batchStarts.reduce<Promise<void>>(async (previous, start) => {
    await previous;
    const items = Array.from({ length: Math.min(SEED_BATCH_SIZE, SEEDED_SOURCE_COUNT - start) }, (_, offset) =>
      seedItemOf({ index: start + offset }),
    );
    const outcome = await vi.waitFor(
      () =>
        contentOfCall<{ results: { outcome: string }[] }>({
          token: owner.accessToken,
          name: Tool.ImportSources,
          args: { items },
        }),
      { timeout: SEED_TIMEOUT_MILLISECONDS, interval: SEED_RETRY_INTERVAL_MILLISECONDS },
    );
    if (outcome.results.some((result) => result.outcome !== ImportOutcome.Created)) throw new Error('a seeded source was not created');
  }, Promise.resolve());
}

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), DIRECTORY_PREFIX));
  migrateDatabase({ directory });
  server = await startServer({ directory, variables: {}, ai: AiMode.Local });
  browser = await openBrowser();
  await enrollPasskey({ page: browser.page, inviteAddress: await createInvite({ directory, label: 'e2e backlog owner' }) });
  owner = await connect({ page: browser.page, role: AgentRole.Owner });
  await contentOfCall({ token: owner.accessToken, name: Tool.SetConnectionBoxes, args: { mode: ConnectionBoxMode.All } });
  await contentOfCall({ token: owner.accessToken, name: Tool.CreateBox, args: HOUSE });
}, 300_000);

afterAll(async () => {
  await browser?.browser.close();
  await server?.stop();
  await rm(directory, { recursive: true, force: true });
});

describe('edge extraction backlog on a large brain', () => {
  it('scans every seeded source and still answers with the exact counts', async () => {
    await seedSources();
    const backlog = await contentOfCall<BacklogOutcome>({
      token: owner.accessToken,
      name: Tool.EdgeExtractionBacklog,
      args: { limit: BACKLOG_LIMIT },
    });
    expect(backlog).toEqual({ enqueued: 0, alreadyQueued: SEEDED_SOURCE_COUNT, ineligible: 0, remaining: 0 });
  }, SEED_TIMEOUT_MILLISECONDS);
});
