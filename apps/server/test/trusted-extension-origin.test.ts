import { SELF } from 'cloudflare:test';
import { AgentRole } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { HttpHeader, HttpStatus } from '../src/enums';
import { ExtensionOrigin } from '../src/config';
import { obtainToken, PROTOCOL_HEADERS, RESOURCE_ADDRESS } from './client';
import { primaryOwner } from './owners';

const UNLISTED_IDENTIFIER = 'abcdefghijklmnopabcdefghijklmnop';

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
});
