import { tmpdir } from 'node:os';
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
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { enrollPasskey, openBrowser } from './browser';
import type { SignedInBrowser } from './types/browser.types';
import { DIRECTORY_PREFIX } from './constants';
import { createInvite } from './invite';
import { contentOfCall } from './mcp-client';
import { connect } from './oauth';
import type { Connection } from './types/oauth.types';
import { AiMode, migrateDatabase, startServer } from './server';
import type { RunningServerHandle } from './types/server.types';

const fileSystem = nodeFileSystemOf();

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
let server: RunningServerHandle;
let browser: SignedInBrowser;
let owner: Connection;

beforeAll(async () => {
  directory = await fileSystem.makeTemporaryDirectory({ parent: tmpdir(), prefix: DIRECTORY_PREFIX });
  migrateDatabase({ directory });
  server = await startServer({ directory, variables: { EMBEDDING_DAILY_SPEND_CAP_USD: TINY_CAP }, ai: AiMode.Local });
  browser = await openBrowser();
  await enrollPasskey({ page: browser.page, inviteAddress: await createInvite({ directory, label: 'e2e owner day cap' }) });
  owner = await connect({ page: browser.page, role: AgentRole.Owner });
  await contentOfCall({ token: owner.accessToken, name: Tool.SetConnectionBoxes, args: { mode: ConnectionBoxMode.All } });
  await contentOfCall({ token: owner.accessToken, name: Tool.CreateBox, args: CAREER });
  const beforeZoneChange = await contentOfCall<StatusOutcome>({ token: owner.accessToken, name: Tool.Status, args: {} });
  await contentOfCall({ token: owner.accessToken, name: Tool.SetUserLocale, args: { locale: DEFAULT_LOCALE, timeZone: OWNER_TIME_ZONE } });
  const afterZoneChange = await contentOfCall<StatusOutcome>({ token: owner.accessToken, name: Tool.Status, args: {} });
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
    });
  }, Promise.resolve());
});

afterAll(async () => {
  await browser.browser.close();
  await server.stop();
  await fileSystem.removeTree({ path: directory });
});

describe('the embedding cap on the owner local day', () => {
  it('spends the cap on the first batch, refuses the rest, and reports the owner local midnight as the reset', async () => {
    await vi.waitFor(
      async () => {
        const status = await contentOfCall<StatusOutcome>({ token: owner.accessToken, name: Tool.Status, args: {} });
        expect(status.vectorBackfill.reason).toBe(EMBEDDING_SPEND_CAP_REASON);
      },
      { timeout: 120_000, interval: 5_000 },
    );
    const status = await contentOfCall<StatusOutcome>({ token: owner.accessToken, name: Tool.Status, args: {} });
    expect(status.vectorBackfill.spentTodayUsd).toBeGreaterThan(Number(TINY_CAP));
    expect(status.vectorBackfill.capUsd).toBe(Number(TINY_CAP));
    expect(status.vectorBackfill.resetsAt).toBe(
      new Date(nextLocalMidnightMilliseconds({ milliseconds: Date.now(), timeZone: OWNER_TIME_ZONE })).toISOString(),
    );
  });
});
