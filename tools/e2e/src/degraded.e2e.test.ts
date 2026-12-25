import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentRole } from '@akasha/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enrollPasskey, openBrowser, type SignedInBrowser } from './browser';
import { DIRECTORY_PREFIX, SERVER_ORIGIN } from './constants';
import { createInvite } from './invite';
import { connect, type Connection } from './oauth';
import { directoryRowsOf, migrateDatabase, AiMode, startServer, type RunningServer } from './server';
import { e2ePorts } from './e2e-ports';

const MCP_ROUTE = '/mcp';
const OWNERS_TABLE = 'owners';
const OUTAGE_TABLE = 'owners_outage';
const PROTOCOL_HEADERS = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
const LIST_TOOLS_BODY = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });

let directory: string;
let server: RunningServer;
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
  directory = await mkdtemp(join(tmpdir(), DIRECTORY_PREFIX));
  migrateDatabase({ directory, ports: e2ePorts });
  server = await startServer({ directory, ai: AiMode.Local, ports: e2ePorts });
  browser = await openBrowser();
  const mcpAddress = await enrollPasskey({
    page: browser.page,
    inviteAddress: await createInvite({ directory, label: 'e2e degraded', ports: e2ePorts }),
  });
  expect(mcpAddress).toBe(`${SERVER_ORIGIN}/mcp`);
  owner = await connect({ page: browser.page, role: AgentRole.Owner, ports: e2ePorts });
});

afterAll(async () => {
  await browser.browser.close();
  await server.stop();
  await rm(directory, { recursive: true, force: true });
});

describe('directory outage on an authenticated MCP request', () => {
  it('answers 503 while the owner directory cannot be read, and serves again once it can', async () => {
    expect((await listToolsWith({ token: owner.accessToken })).status).toBe(200);
    directoryRowsOf<unknown>({ directory, sql: `ALTER TABLE ${OWNERS_TABLE} RENAME TO ${OUTAGE_TABLE}`, ports: e2ePorts });
    try {
      expect((await listToolsWith({ token: owner.accessToken })).status).toBe(503);
    } finally {
      directoryRowsOf<unknown>({ directory, sql: `ALTER TABLE ${OUTAGE_TABLE} RENAME TO ${OWNERS_TABLE}`, ports: e2ePorts });
    }
    expect((await listToolsWith({ token: owner.accessToken })).status).toBe(200);
  });
});
