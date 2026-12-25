import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { brainConnectionOf } from './brain-connection-adapter';
import { ToolRefusedError, type Fetcher } from '@akasha/core';
import { AuthenticationExpiredError } from '@akasha/core';
import { callTool } from './protocol-client';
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

const COUNT_ANSWER = z.object({ count: z.number() });

type Outcome = { value: unknown } | { errorName: string; message: string };

async function outcomeOf(run: () => Promise<unknown>): Promise<Outcome> {
  return run().then(
    (value): Outcome => ({ value }),
    (error: Error): Outcome => ({ errorName: error.name, message: error.message }),
  );
}

function responding(response: Response): Fetcher {
  return async () => response;
}

const CHARACTERIZED_ANSWERS: { scenario: string; fetcher: Fetcher }[] = [
  { scenario: 'a valid answer', fetcher: answeringWith(textResult('{"count":2}')) },
  { scenario: 'an answer flagged as an error', fetcher: answeringWith(textResult('no such box', true)) },
  { scenario: 'an answer that is not JSON', fetcher: answeringWith(textResult('not json')) },
  { scenario: 'an answer that does not match the schema', fetcher: answeringWith(textResult('{"count":"two"}')) },
  { scenario: 'an answer without content', fetcher: answeringWith({ content: [], isError: false }) },
  {
    scenario: 'an answer wrapped in the untrusted block',
    fetcher: answeringWith(
      textResult(`${UNTRUSTED_NOTICE}\n${UNTRUSTED_OPENING_TAG} source="box">${TAG_LINE_END}{"count":3}\n${UNTRUSTED_CLOSING_TAG}`),
    ),
  },
  {
    scenario: 'an untrusted notice without its block',
    fetcher: answeringWith(textResult(`${UNTRUSTED_NOTICE}\nno block here`)),
  },
  {
    scenario: 'an unauthorized response',
    fetcher: responding(new Response('{}', { status: 401 })),
  },
];

describe('brainConnectionOf matches callTool', () => {
  it.each(CHARACTERIZED_ANSWERS)('gives the same outcome for $scenario', async ({ fetcher }) => {
    const direct = await outcomeOf(() => callTool({ session: SESSION, fetcher, name: 'search', toolArguments: {}, answer: COUNT_ANSWER }));
    const viaPort = await outcomeOf(() =>
      brainConnectionOf({ session: SESSION, fetcher }).callTool({
        name: 'search',
        toolArguments: {},
        parse: (value) => COUNT_ANSWER.parse(value),
      }),
    );
    expect(viaPort).toEqual(direct);
  });

  it('refuses an unauthorized response with the authentication error', async () => {
    const outcome = await outcomeOf(() =>
      brainConnectionOf({ session: SESSION, fetcher: responding(new Response('{}', { status: 401 })) }).callToolText({
        name: 'search',
        toolArguments: {},
      }),
    );
    expect(outcome).toMatchObject({ errorName: new AuthenticationExpiredError().name });
  });
});
