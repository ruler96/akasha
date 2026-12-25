import { AgentRole } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { callProtocol, obtainToken } from './client';
import { withBrain } from './adapters/brain';
import { primaryOwner } from './owners';
import { HttpHeader, HttpStatus } from '../src/enums';

const MCP_REQUESTS_PER_WINDOW = 120;
const MCP_WINDOW_SECONDS = 60;
const MCP_BURST_REQUESTS = 2 * MCP_REQUESTS_PER_WINDOW + 1;
const MCP_RATE_LIMIT_TEST_TIMEOUT_MILLISECONDS = 60 * 1000;

describe('the MCP endpoint tells a rate-limited owner when to come back', () => {
  it(
    'answers 429 with Retry-After set to the window length, so a client waits instead of guessing',
    async () => {
      await withBrain({ owner: primaryOwner(), work: async () => undefined });
      const { access_token: token } = await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner });
      const responses = await Promise.all(
        Array.from({ length: MCP_BURST_REQUESTS }, () => callProtocol({ token, method: 'tools/list', params: {} })),
      );
      const refusal = responses.find((response) => response.status === HttpStatus.TooManyRequests);
      expect(refusal?.status).toBe(HttpStatus.TooManyRequests);
      expect(refusal?.headers.get(HttpHeader.RetryAfter)).toBe(String(MCP_WINDOW_SECONDS));
    },
    MCP_RATE_LIMIT_TEST_TIMEOUT_MILLISECONDS,
  );
});
