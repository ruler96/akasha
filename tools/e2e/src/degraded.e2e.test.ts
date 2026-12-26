import { tmpdir } from 'node:os';
import { AgentRole } from '@akasha/core';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enrollPasskey, openBrowser } from './browser';
import type { SignedInBrowser } from './types/browser.types';
import { DIRECTORY_PREFIX, SERVER_ORIGIN } from './constants';
import { createInvite } from './invite';
import { connect } from './oauth';
import type { Connection } from './types/oauth.types';
import { e2ePortsOf } from './e2e-ports';
import { migrateDatabase, AiMode, startServer } from './server';
import type { RunningServerHandle } from './types/server.types';

const fileSystem = nodeFileSystemOf();

const MCP_ROUTE = '/mcp';
const OWNERS_TABLE = 'owners';
const OUTAGE_TABLE = 'owners_outage';
const PROTOCOL_HEADERS = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
const LIST_TOOLS_BODY = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });

let directory: string;
let server: RunningServerHandle;
let browser: SignedInBrowser;
let owner: Connection;

function listToolsWith({ token }: { token: string }): Promise<Response> {
  return fetch(`${SERVER_ORIGIN}${MCP_ROUTE}`, {
    method: 'POST',
    headers: { ...PROTOCOL_HEADERS, authorization: `Bearer ${token}` },
    body: LIST_TOOLS_BODY,
  });
}

beforeAll(async () => {
  directory = await fileSystem.makeTemporaryDirectory({ parent: tmpdir(), prefix: DIRECTORY_PREFIX });
  migrateDatabase({ directory });
  server = await startServer({ directory, ai: AiMode.Local });
  browser = await openBrowser();
  const mcpAddress = await enrollPasskey({ page: browser.page, inviteAddress: await createInvite({ directory, label: 'e2e degraded' }) });
  expect(mcpAddress).toBe(`${SERVER_ORIGIN}/mcp`);
  owner = await connect({ page: browser.page, role: AgentRole.Owner });
});

afterAll(async () => {
  await browser.browser.close();
  await server.stop();
  await fileSystem.removeTree({ path: directory });
});

describe('directory outage on an authenticated MCP request', () => {
  it('answers 503 while the owner directory cannot be read, and serves again once it can', async () => {
    expect((await listToolsWith({ token: owner.accessToken })).status).toBe(200);
    e2ePortsOf({ directory }).directoryInspection.renameTable({ from: OWNERS_TABLE, to: OUTAGE_TABLE });
    try {
      expect((await listToolsWith({ token: owner.accessToken })).status).toBe(503);
    } finally {
      e2ePortsOf({ directory }).directoryInspection.renameTable({ from: OUTAGE_TABLE, to: OWNERS_TABLE });
    }
    expect((await listToolsWith({ token: owner.accessToken })).status).toBe(200);
  });
});
