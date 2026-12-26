import { AgentRole, HTTP_OK_STATUS_CODE } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { callProtocol, obtainToken, refreshToken } from './client';
import { primaryOwner } from './owners';

function statusOf({ accessToken }: { accessToken: string }): Promise<number> {
  return callProtocol({ token: accessToken, method: 'tools/list', params: {} }).then((response) => response.status);
}

describe('access tokens after the grant refreshes', () => {
  it('keeps the previous access token valid after a refresh issues a newer one', async () => {
    const issued = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    expect(await statusOf({ accessToken: issued.access_token })).toBe(HTTP_OK_STATUS_CODE);
    const response = await refreshToken({ clientId: issued.clientId, refreshToken: issued.refresh_token });
    const rotated = await response.json<{ access_token: string }>();
    expect(await statusOf({ accessToken: rotated.access_token })).toBe(HTTP_OK_STATUS_CODE);
    expect(await statusOf({ accessToken: issued.access_token })).toBe(HTTP_OK_STATUS_CODE);
  });
});
