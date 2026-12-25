import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  AgentRole,
  ConnectionBoxMode,
  Domain,
  EMBEDDING_SPEND_CAP_REASON,
  MediaType,
  Sensitivity,
  Tool,
  VectorLegStatus,
} from '@akasha/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enrollPasskey, openBrowser, type SignedInBrowser } from './browser';
import { DIRECTORY_PREFIX } from './constants';
import { createInvite } from './invite';
import { contentOfCall } from './mcp-client';
import { connect, type Connection } from './oauth';
import { AiMode, migrateDatabase, startServer, type RunningServer } from './server';
import { e2ePorts } from './e2e-ports';

const ZERO_CAP = '0';
const CAREER = { slug: 'career', name: 'Career', domain: Domain.Work, sensitivity: Sensitivity.Personal };
const MEMO_TEXT = 'Embedding memo\nPending: send the synthetic embedding check to Marta';
const SEARCH_TERM = 'embedding';

type SearchOutcome = { sources: { sourceId: string }[]; vectorLeg: string };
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
  server = await startServer({ directory, variables: { EMBEDDING_DAILY_SPEND_CAP_USD: ZERO_CAP }, ai: AiMode.Local, ports: e2ePorts });
  browser = await openBrowser();
  await enrollPasskey({
    page: browser.page,
    inviteAddress: await createInvite({ directory, label: 'e2e embedding cap', ports: e2ePorts }),
  });
  owner = await connect({ page: browser.page, role: AgentRole.Owner, ports: e2ePorts });
  await contentOfCall({ token: owner.accessToken, name: Tool.SetConnectionBoxes, args: { mode: ConnectionBoxMode.All }, ports: e2ePorts });
  await contentOfCall({ token: owner.accessToken, name: Tool.CreateBox, args: CAREER, ports: e2ePorts });
  await contentOfCall({
    token: owner.accessToken,
    name: Tool.Remember,
    args: {
      sourceType: MediaType.Note,
      title: 'Embedding memo',
      model: 'e2e',
      text: MEMO_TEXT,
      box: CAREER.slug,
      domain: CAREER.domain,
      sensitivity: CAREER.sensitivity,
    },
    ports: e2ePorts,
  });
});

afterAll(async () => {
  await browser.browser.close();
  await server.stop();
  await rm(directory, { recursive: true, force: true });
});

describe('the daily embedding spend cap at zero', () => {
  it('answers search from the lexical leg and keeps the source pending with the visible reason, without spending', async () => {
    const outcome = await contentOfCall<SearchOutcome>({
      token: owner.accessToken,
      name: Tool.Search,
      args: { terms: [SEARCH_TERM] },
      ports: e2ePorts,
    });
    expect(outcome.sources.length).toBeGreaterThan(0);
    expect(outcome.vectorLeg).toBe(VectorLegStatus.Unavailable);
    const status = await contentOfCall<StatusOutcome>({ token: owner.accessToken, name: Tool.Status, args: {}, ports: e2ePorts });
    expect(status.vectorBackfill).toEqual({
      pendingSources: 1,
      spentTodayUsd: 0,
      capUsd: Number(ZERO_CAP),
      reason: EMBEDDING_SPEND_CAP_REASON,
      resetsAt: expect.any(String),
    });
  });
});
