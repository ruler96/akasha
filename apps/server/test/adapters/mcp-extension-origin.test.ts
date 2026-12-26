import { testWorker } from './test-worker';
import { AgentRole } from '@akasha/core';
import { createMcpHandler } from 'agents/mcp/server';
import { describe, expect, it, vi } from 'vitest';
import { ExtensionOrigin } from '../../src/extension-origin';
import { RESOURCE_ROUTE } from '../../src/constants';
import { HttpHeader, HttpStatus } from '../../src/enums';
import { obtainToken, ORIGIN_ADDRESS, PROTOCOL_HEADERS, RESOURCE_ADDRESS } from '../client';
import { primaryOwner } from '../owners';

const EXTENSION_ORIGIN = `${ExtensionOrigin.Prefix}abcdefghijklmnopabcdefghijklmnop`;
const LOCALHOST_ORIGIN = 'http://localhost:8787';

function mcpListToolsRequest({ token, origin }: { token: string; origin: string }): Promise<Response> {
  return testWorker.fetch(RESOURCE_ADDRESS, {
    method: 'POST',
    headers: { ...PROTOCOL_HEADERS, authorization: `Bearer ${token}`, [HttpHeader.Origin]: origin },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  });
}

describe('extension origins on the MCP route', () => {
  it('refuses a chrome-extension origin with a valid token', async () => {
    const token = await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner });
    const response = await mcpListToolsRequest({ token: token.access_token, origin: EXTENSION_ORIGIN });
    expect(response.status).toBe(HttpStatus.Forbidden);
  });

  it('does not refuse localhost', async () => {
    const token = await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner });
    const response = await mcpListToolsRequest({ token: token.access_token, origin: LOCALHOST_ORIGIN });
    expect(response.status).not.toBe(HttpStatus.Forbidden);
  });

  it('refuses a chrome-extension origin in the handler itself, before any tool is built', async () => {
    const buildTools = vi.fn((): never => {
      throw new Error('tools built before the origin check');
    });
    const handler = createMcpHandler(buildTools, { route: RESOURCE_ROUTE });
    const response = await handler.fetch(
      new Request(`${ORIGIN_ADDRESS}${RESOURCE_ROUTE}`, {
        method: 'POST',
        headers: { ...PROTOCOL_HEADERS, [HttpHeader.Origin]: EXTENSION_ORIGIN },
        body: '{}',
      }),
    );
    expect(response.status).toBe(HttpStatus.Forbidden);
    expect(buildTools).not.toHaveBeenCalled();
  });
});
