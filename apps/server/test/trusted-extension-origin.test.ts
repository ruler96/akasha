import { SELF } from 'cloudflare:test';
import { AgentRole } from '@akasha/core';
import { createMcpHandler } from 'agents/mcp/server';
import { describe, expect, it, vi } from 'vitest';
import { allowedOriginHostnamesOf, ExtensionOrigin } from '../src/config';
import { RESOURCE_ROUTE } from '../src/constants';
import { HttpHeader, HttpStatus } from '../src/enums';
import { obtainToken, ORIGIN_ADDRESS, PROTOCOL_HEADERS, RESOURCE_ADDRESS } from './client';
import { primaryOwner } from './owners';

const UNLISTED_IDENTIFIER = 'abcdefghijklmnopabcdefghijklmnop';
const LISTED_IDENTIFIER = 'ponmlkjihgfedcbaponmlkjihgfedcba';

function mcpListToolsRequest({ token, origin }: { token: string; origin: string }): Promise<Response> {
  return SELF.fetch(RESOURCE_ADDRESS, {
    method: 'POST',
    headers: { ...PROTOCOL_HEADERS, authorization: `Bearer ${token}`, [HttpHeader.Origin]: origin },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  });
}

describe('extension origins on the MCP route', () => {
  it('refuses an extension origin when no extension is trusted', async () => {
    const token = await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner });
    const response = await mcpListToolsRequest({
      token: token.access_token,
      origin: `${ExtensionOrigin.Prefix}${UNLISTED_IDENTIFIER}`,
    });
    expect(response.status).toBe(HttpStatus.Forbidden);
  });

  it('does not refuse localhost when no extension is trusted', async () => {
    const token = await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner });
    const response = await mcpListToolsRequest({ token: token.access_token, origin: 'http://localhost:8787' });
    expect(response.status).not.toBe(HttpStatus.Forbidden);
  });

  it('refuses an unlisted extension origin in the handler itself, before any tool is built', async () => {
    const buildTools = vi.fn((): never => {
      throw new Error('tools built before the origin check');
    });
    const handler = createMcpHandler(buildTools, {
      route: RESOURCE_ROUTE,
      allowedOriginHostnames: allowedOriginHostnamesOf({ trustedExtensionIds: [LISTED_IDENTIFIER] }),
    });
    const response = await handler.fetch(
      new Request(`${ORIGIN_ADDRESS}${RESOURCE_ROUTE}`, {
        method: 'POST',
        headers: { ...PROTOCOL_HEADERS, [HttpHeader.Origin]: `${ExtensionOrigin.Prefix}${UNLISTED_IDENTIFIER}` },
        body: '{}',
      }),
    );
    expect(response.status).toBe(HttpStatus.Forbidden);
    expect(buildTools).not.toHaveBeenCalled();
  });
});
