import { tmpdir } from 'node:os';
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
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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

const ZERO_CAP = '0';
const CAREER = { slug: 'career', name: 'Career', domain: Domain.Work, sensitivity: Sensitivity.Personal };
const MEMO_TEXT = 'Embedding memo\nPending: send the synthetic embedding check to Marta';
const SEARCH_TERM = 'embedding';

type SearchOutcome = { sources: { sourceId: string }[]; vectorLeg: string };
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
  server = await startServer({ directory, variables: { EMBEDDING_DAILY_SPEND_CAP_USD: ZERO_CAP }, ai: AiMode.Local });
  browser = await openBrowser();
  await enrollPasskey({ page: browser.page, inviteAddress: await createInvite({ directory, label: 'e2e embedding cap' }) });
  owner = await connect({ page: browser.page, role: AgentRole.Owner });
  await contentOfCall({ token: owner.accessToken, name: Tool.SetConnectionBoxes, args: { mode: ConnectionBoxMode.All } });
  await contentOfCall({ token: owner.accessToken, name: Tool.CreateBox, args: CAREER });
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
  });
});

afterAll(async () => {
  await browser.browser.close();
  await server.stop();
  await fileSystem.removeTree({ path: directory });
});

describe('the daily embedding spend cap at zero', () => {
  it('answers search from the lexical leg and keeps the source pending with the visible reason, without spending', async () => {
    const outcome = await contentOfCall<SearchOutcome>({ token: owner.accessToken, name: Tool.Search, args: { terms: [SEARCH_TERM] } });
    expect(outcome.sources.length).toBeGreaterThan(0);
    expect(outcome.vectorLeg).toBe(VectorLegStatus.Unavailable);
    const status = await contentOfCall<StatusOutcome>({ token: owner.accessToken, name: Tool.Status, args: {} });
    expect(status.vectorBackfill).toEqual({
      pendingSources: 1,
      spentTodayUsd: 0,
      capUsd: Number(ZERO_CAP),
      reason: EMBEDDING_SPEND_CAP_REASON,
      resetsAt: expect.any(String),
    });
  });
});
