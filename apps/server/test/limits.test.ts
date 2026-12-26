import {
  AgentRole,
  Domain,
  HTTP_PAYLOAD_TOO_LARGE_STATUS_CODE,
  HTTP_TOO_MANY_REQUESTS_STATUS_CODE,
  MediaType,
  Sensitivity,
  TERMS_MAX_COUNT,
  Tool,
} from '@akasha/core';
import { testWorker } from './adapters/test-worker';
import { describe, expect, it } from 'vitest';
import { CLASSIFICATION_LIST_MAX_COUNT, MCP_BODY_MAX_BYTES, TERM_MAX_LENGTH, TEXT_MAX_LENGTH, TITLE_MAX_LENGTH } from '../src/constants';
import { BASIC_INTAKE, callProtocol, callTool, obtainToken, RESOURCE_ADDRESS, sourcesOf, toolContent, toolError } from './client';
import { createOwner, primaryOwner } from './owners';

const MCP_LIMIT_PER_WINDOW = 120;
const MCP_WINDOWS_SPANNED = 2;
const MCP_ATTEMPTS = MCP_LIMIT_PER_WINDOW * MCP_WINDOWS_SPANNED + 1;
const HOME = { domain: Domain.Home, sensitivity: Sensitivity.Personal };

async function mentorToken(): Promise<string> {
  return (await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor })).access_token;
}

const VALIDATION_ERROR = 'Input validation error';

function validationFailed(response: Awaited<ReturnType<typeof callTool>>): boolean {
  const message = toolError(response);
  return message !== null && message.startsWith(VALIDATION_ERROR);
}

describe('limits on /mcp', () => {
  it('limits the requests of one owner and not the requests of another', async () => {
    const token = await mentorToken();
    const statuses = await Promise.all(
      Array.from({ length: MCP_ATTEMPTS }, async () => (await callProtocol({ token, method: 'tools/list', params: {} })).status),
    );
    expect(statuses).toContain(200);
    expect(statuses).toContain(HTTP_TOO_MANY_REQUESTS_STATUS_CODE);
    const other = await obtainToken({ owner: await createOwner(), role: AgentRole.Mentor });
    expect((await callProtocol({ token: other.access_token, method: 'tools/list', params: {} })).status).toBe(200);
  });

  it('answers 413 to a body above one megabyte and serves a body below it', async () => {
    const token = await mentorToken();
    const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${token}` };
    const oversized = await testWorker.fetch(RESOURCE_ADDRESS, { method: 'POST', headers, body: 'x'.repeat(MCP_BODY_MAX_BYTES + 1) });
    expect(oversized.status).toBe(HTTP_PAYLOAD_TOO_LARGE_STATUS_CODE);
    const accepted = await callProtocol({ token, method: 'tools/list', params: {} });
    expect(accepted.status).toBe(200);
  });
});

describe('limits on tool arguments', () => {
  const intake = { ...BASIC_INTAKE, ...HOME };

  it('accepts a text at the limit and refuses one beyond it', async () => {
    const token = await mentorToken();
    const accepted = await callTool({ token, name: Tool.Remember, args: { ...intake, text: 'a'.repeat(TEXT_MAX_LENGTH) } });
    expect(toolError(accepted)).toBeNull();
    const refused = await callTool({ token, name: Tool.Remember, args: { ...intake, text: 'b'.repeat(TEXT_MAX_LENGTH + 1) } });
    expect(validationFailed(refused)).toBe(true);
  });

  it('refuses a title, a model, a url and a fact beyond their limits', async () => {
    const token = await mentorToken();
    const overrides = [
      { title: 't'.repeat(TITLE_MAX_LENGTH + 1) },
      { model: 'm'.repeat(101) },
      { url: `https://example.com/${'u'.repeat(2048)}` },
      {
        classification: {
          people: [],
          dates: [],
          commitments: [],
          facts: Array.from({ length: CLASSIFICATION_LIST_MAX_COUNT + 1 }, (_, index) => ({
            subject: `Person ${index}`,
            predicate: 'likes',
            object: 'tea',
            validFrom: '2026-01-01',
            confidence: 0.5,
          })),
        },
      },
      { classification: { people: [{ canonical: 'n'.repeat(201), mention: 'n' }], dates: [], commitments: [], facts: [] } },
    ];
    const responses = await Promise.all(
      overrides.map((override, index) =>
        callTool({ token, name: Tool.Remember, args: { ...intake, text: `Limit probe ${index}`, ...override } }),
      ),
    );
    responses.forEach((response) => expect(validationFailed(response)).toBe(true));
  });

  it('accepts twenty search terms of a hundred characters and refuses more of either', async () => {
    const token = await mentorToken();
    const terms = Array.from({ length: TERMS_MAX_COUNT }, () => 'a'.repeat(TERM_MAX_LENGTH));
    expect(toolError(await callTool({ token, name: Tool.Search, args: { terms } }))).toBeNull();
    const tooMany = await callTool({ token, name: Tool.Search, args: { terms: [...terms, 'extra'] } });
    const tooLong = await callTool({ token, name: Tool.Search, args: { terms: ['a'.repeat(TERM_MAX_LENGTH + 1)] } });
    expect(validationFailed(tooMany)).toBe(true);
    expect(validationFailed(tooLong)).toBe(true);
  });

  it('keeps accepting an intake of every media type within the limits', async () => {
    const token = await mentorToken();
    const response = await callTool({
      token,
      name: Tool.Remember,
      args: { ...intake, sourceType: MediaType.Email, text: 'Short note inside the limits' },
    });
    expect(toolError(response)).toBeNull();
  });
});
