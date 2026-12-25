import { describe, expect, it } from 'vitest';
import { brainConnectionOf } from './brain-connection-adapter';
import type { Fetcher } from '@akasha/core';
import { ToolRefusedError } from './protocol-client';
import { TAG_LINE_END, UNTRUSTED_CLOSING_TAG, UNTRUSTED_NOTICE, UNTRUSTED_OPENING_TAG } from '../constants';

const SESSION = { serverUrl: 'https://akasha.example/mcp', token: 'session-token' };

function answeringWith(result: unknown): Fetcher {
  return async () => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }), { headers: { 'content-type': 'application/json' } });
}

function textResult(text: string, isError = false): { content: { type: 'text'; text: string }[]; isError: boolean } {
  return { content: [{ type: 'text', text }], isError };
}

describe('brainConnectionOf', () => {
  it('returns the text of the tool answer', async () => {
    const connection = brainConnectionOf({ session: SESSION, fetcher: answeringWith(textResult('plain answer')) });
    expect(await connection.callToolText({ name: 'search', toolArguments: {} })).toBe('plain answer');
  });

  it('parses the tool answer with the given parser', async () => {
    const connection = brainConnectionOf({ session: SESSION, fetcher: answeringWith(textResult('{"count":2}')) });
    const answer = await connection.callTool({
      name: 'search',
      toolArguments: {},
      parse: (value) => (value as { count: number }).count,
    });
    expect(answer).toBe(2);
  });

  it('unwraps the untrusted content block before parsing', async () => {
    const wrapped = `${UNTRUSTED_NOTICE}\n${UNTRUSTED_OPENING_TAG} source="box">${TAG_LINE_END}{"count":3}\n${UNTRUSTED_CLOSING_TAG}`;
    const connection = brainConnectionOf({ session: SESSION, fetcher: answeringWith(textResult(wrapped)) });
    const answer = await connection.callTool({
      name: 'search',
      toolArguments: {},
      parse: (value) => (value as { count: number }).count,
    });
    expect(answer).toBe(3);
  });

  it('refuses a tool answer flagged as an error', async () => {
    const connection = brainConnectionOf({ session: SESSION, fetcher: answeringWith(textResult('no such box', true)) });
    await expect(connection.callToolText({ name: 'search', toolArguments: {} })).rejects.toBeInstanceOf(ToolRefusedError);
  });
});
