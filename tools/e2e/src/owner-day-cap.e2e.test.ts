import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  AgentRole,
  ConnectionBoxMode,
  DEFAULT_LOCALE,
  Domain,
  EMBEDDING_SPEND_CAP_REASON,
  MediaType,
  nextLocalMidnightMilliseconds,
  Sensitivity,
  Tool,
} from '@akasha/core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { enrollPasskey, openBrowser, type SignedInBrowser } from './browser';
import { DIRECTORY_PREFIX } from './constants';
import { createInvite } from './invite';
import { contentOfCall } from './mcp-client';
import { connect, type Connection } from './oauth';
import { AiMode, migrateDatabase, startServer, type RunningServer } from './server';
import { e2ePorts } from './e2e-ports';

const OWNER_TIME_ZONE = 'Pacific/Kiritimati';
const TINY_CAP = '0.000001';
const CAREER = { slug: 'career', name: 'Career', domain: Domain.Work, sensitivity: Sensitivity.Personal };
const MEMO_COUNT = 40;
const MEMO_TEXTS = Array.from(
  { length: MEMO_COUNT },
  (_, index) => `Owner day memo ${index}\nPending: send synthetic cap check ${index} to Marta`,
);

type StatusOutcome = {
  vectorBackfill: { pendingSources: number; spentTodayUsd: number; capUsd: number; reason: string | null; resetsAt: string };
};

let directory: string;
let server: RunningServer;
let browser: SignedInBrowser;
let owner: Connection;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), DIRECTORY_PREFIX));
  migrateDatabase({ directory, ports: e2ePorts });
  server = await startServer({ directory, variables: { EMBEDDING_DAILY_SPEND_CAP_USD: TINY_CAP }, ai: AiMode.Local, ports: e2ePorts });
  browser = await openBrowser();
  await enrollPasskey({
    page: browser.page,
    inviteAddress: await createInvite({ directory, label: 'e2e owner day cap', ports: e2ePorts }),
  });
  owner = await connect({ page: browser.page, role: AgentRole.Owner, ports: e2ePorts });
  await contentOfCall({ token: owner.accessToken, name: Tool.SetConnectionBoxes, args: { mode: ConnectionBoxMode.All }, ports: e2ePorts });
  await contentOfCall({ token: owner.accessToken, name: Tool.CreateBox, args: CAREER, ports: e2ePorts });
  const beforeZoneChange = await contentOfCall<StatusOutcome>({ token: owner.accessToken, name: Tool.Status, args: {}, ports: e2ePorts });
  await contentOfCall({
    token: owner.accessToken,
    name: Tool.SetUserLocale,
    args: { locale: DEFAULT_LOCALE, timeZone: OWNER_TIME_ZONE },
    ports: e2ePorts,
  });
  const afterZoneChange = await contentOfCall<StatusOutcome>({ token: owner.accessToken, name: Tool.Status, args: {}, ports: e2ePorts });
  expect(afterZoneChange.vectorBackfill.resetsAt).not.toBe(beforeZoneChange.vectorBackfill.resetsAt);
  await MEMO_TEXTS.reduce(async (previous, text, index) => {
    await previous;
    await contentOfCall({
      token: owner.accessToken,
      name: Tool.Remember,
      args: {
        sourceType: MediaType.Note,
        title: `Owner day memo ${index}`,
        model: 'e2e',
        text,
        box: CAREER.slug,
        domain: CAREER.domain,
        sensitivity: CAREER.sensitivity,
      },
      ports: e2ePorts,
    });
  }, Promise.resolve());
});

afterAll(async () => {
  await browser.browser.close();
  await server.stop();
  await rm(directory, { recursive: true, force: true });
});

describe('the embedding cap on the owner local day', () => {
  it('spends the cap on the first batch, refuses the rest, and reports the owner local midnight as the reset', async () => {
    await vi.waitFor(
      async () => {
        const status = await contentOfCall<StatusOutcome>({ token: owner.accessToken, name: Tool.Status, args: {}, ports: e2ePorts });
        expect(status.vectorBackfill.reason).toBe(EMBEDDING_SPEND_CAP_REASON);
      },
      { timeout: 120_000, interval: 5_000 },
    );
    const status = await contentOfCall<StatusOutcome>({ token: owner.accessToken, name: Tool.Status, args: {}, ports: e2ePorts });
    expect(status.vectorBackfill.spentTodayUsd).toBeGreaterThan(Number(TINY_CAP));
    expect(status.vectorBackfill.capUsd).toBe(Number(TINY_CAP));
    expect(status.vectorBackfill.resetsAt).toBe(
      new Date(nextLocalMidnightMilliseconds({ milliseconds: Date.now(), timeZone: OWNER_TIME_ZONE })).toISOString(),
    );
  });
});
