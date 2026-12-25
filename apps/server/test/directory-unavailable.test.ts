import { AgentRole } from '@akasha/core';
import { describe, expect, it, vi } from 'vitest';
import { callProtocol, obtainToken } from './client';
import { primaryOwner } from './owners';
import { env } from './adapters/runtime-harness';

const STATUS = { unavailable: 503 };

describe('directory failure on an authenticated request', () => {
  it('answers 503 when the directory cannot be read', async () => {
    const { access_token: token } = await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner });
    const failingPrepare = vi.spyOn(env.DIRECTORY, 'prepare').mockImplementation(() => {
      throw new Error('D1_ERROR: database is unavailable');
    });
    const response = await callProtocol({ token, method: 'tools/list', params: {} });
    failingPrepare.mockRestore();
    expect(response.status).toBe(STATUS.unavailable);
  });
});
