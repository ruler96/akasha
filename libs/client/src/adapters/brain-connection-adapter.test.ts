import { describe, expect, it } from 'vitest';
import { ANSWER_POLICY } from '../answer-policy';
import { MEDIA_TRANSFER_TIMEOUT } from '../constants';
import { brainConnectionOf } from './brain-connection-adapter';
import {
  HTTP_SERVER_ERROR_STATUS_CODE,
  SERVER_DETAIL_MAX_CHARACTERS,
  TAG_LINE_END,
  ToolRefusedError,
  UNTRUSTED_CLOSING_TAG,
  UNTRUSTED_NOTICE,
  UNTRUSTED_OPENING_TAG,
  type Fetcher,
} from '@akasha/core';
import { AuthenticationExpiredError } from '@akasha/core';
import { z } from 'zod';

const SESSION = { serverUrl: 'https://akasha.example/mcp', token: 'session-token' };

function answeringWith(result: unknown): Fetcher {
  return async () => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }), { headers: { 'content-type': 'application/json' } });
}

function textResult(text: string, isError = false): { content: { type: 'text'; text: string }[]; isError: boolean } {
  return { content: [{ type: 'text', text }], isError };
}

describe('brainConnectionOf', () => {
  it('returns the text of the tool answer', async () => {
    const connection = brainConnectionOf({
      session: SESSION,
      fetcher: answeringWith(textResult('plain answer')),
      transferTimeout: MEDIA_TRANSFER_TIMEOUT,
      answerPolicy: ANSWER_POLICY,
    });
    expect(await connection.callToolText({ name: 'search', toolArguments: {} })).toBe('plain answer');
  });

  it('parses the tool answer with the given parser', async () => {
    const connection = brainConnectionOf({
      session: SESSION,
      fetcher: answeringWith(textResult('{"count":2}')),
      transferTimeout: MEDIA_TRANSFER_TIMEOUT,
      answerPolicy: ANSWER_POLICY,
    });
    const answer = await connection.callTool({
      name: 'search',
      toolArguments: {},
      parse: (value) => (value as { count: number }).count,
    });
    expect(answer).toBe(2);
  });

  it('unwraps the untrusted content block before parsing', async () => {
    const wrapped = `${UNTRUSTED_NOTICE}\n${UNTRUSTED_OPENING_TAG} source="box">${TAG_LINE_END}{"count":3}\n${UNTRUSTED_CLOSING_TAG}`;
    const connection = brainConnectionOf({
      session: SESSION,
      fetcher: answeringWith(textResult(wrapped)),
      transferTimeout: MEDIA_TRANSFER_TIMEOUT,
      answerPolicy: ANSWER_POLICY,
    });
    const answer = await connection.callTool({
      name: 'search',
      toolArguments: {},
      parse: (value) => (value as { count: number }).count,
    });
    expect(answer).toBe(3);
  });

  it('refuses a tool answer flagged as an error', async () => {
    const connection = brainConnectionOf({
      session: SESSION,
      fetcher: answeringWith(textResult('no such box', true)),
      transferTimeout: MEDIA_TRANSFER_TIMEOUT,
      answerPolicy: ANSWER_POLICY,
    });
    await expect(connection.callToolText({ name: 'search', toolArguments: {} })).rejects.toBeInstanceOf(ToolRefusedError);
  });
});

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

const COUNT_ANSWER = z.object({ count: z.number() });

function countOutcomeOf({ fetcher }: { fetcher: Fetcher }): Promise<Outcome> {
  return outcomeOf(() =>
    brainConnectionOf({ session: SESSION, fetcher, transferTimeout: MEDIA_TRANSFER_TIMEOUT, answerPolicy: ANSWER_POLICY }).callTool({
      name: 'search',
      toolArguments: {},
      parse: (value) => COUNT_ANSWER.parse(value),
    }),
  );
}

describe('brainConnectionOf callTool', () => {
  it('rejects an answer that does not match the schema', async () => {
    const outcome = await countOutcomeOf({ fetcher: answeringWith(textResult('{"count":"two"}')) });
    expect(outcome).toMatchObject({ errorName: 'ZodError' });
  });

  it('rejects an answer that is not JSON', async () => {
    const outcome = await countOutcomeOf({ fetcher: answeringWith(textResult('not json')) });
    expect(outcome).toMatchObject({ errorName: 'SyntaxError' });
  });

  it('rejects an answer without content', async () => {
    const outcome = await countOutcomeOf({ fetcher: answeringWith({ content: [], isError: false }) });
    expect(outcome).toMatchObject({ errorName: 'ZodError' });
  });

  it('rejects an untrusted notice without its block', async () => {
    const outcome = await countOutcomeOf({ fetcher: answeringWith(textResult(`${UNTRUSTED_NOTICE}\nno block here`)) });
    expect(outcome).toMatchObject({ errorName: 'Error', message: 'Server answered without its content block' });
    expect('value' in outcome).toBe(false);
  });
});

describe('brainConnectionOf unauthorized answers', () => {
  it('refuses an unauthorized response with the authentication error', async () => {
    const outcome = await outcomeOf(() =>
      brainConnectionOf({
        session: SESSION,
        fetcher: responding(new Response('{}', { status: 401 })),
        transferTimeout: MEDIA_TRANSFER_TIMEOUT,
        answerPolicy: ANSWER_POLICY,
      }).callToolText({
        name: 'search',
        toolArguments: {},
      }),
    );
    expect(outcome).toMatchObject({ errorName: new AuthenticationExpiredError().name });
  });
});

const PREFIX = 'Server answered 500: ';
const OWNER_ID = 'b592fc06-ec88-4094-9b33-d1849f182912';
const ACCESS_TOKEN = `${OWNER_ID}:fAl-NmXIgFaYmdCs:Fzfwr8ZMswsHwj-tasKh4BFP5TV2cVoT`;
const SHORT_OWNER_TOKEN = 'owner-7:fAl-NmXIgFaYmdCs:Fzfwr8ZMswsHwj-tasKh4BFP5TV2cVoT';

async function failureOf({ fetcher }: { fetcher: Fetcher }): Promise<string> {
  try {
    await brainConnectionOf({
      session: SESSION,
      fetcher,
      transferTimeout: MEDIA_TRANSFER_TIMEOUT,
      answerPolicy: ANSWER_POLICY,
    }).callToolText({
      name: 'search',
      toolArguments: {},
    });
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return 'no error';
}

function serverErrorWith({ body }: { body: string }): Fetcher {
  return responding(new Response(body, { status: HTTP_SERVER_ERROR_STATUS_CODE }));
}

describe('brainConnectionOf server errors', () => {
  it('passes an answered response through without reading its body', async () => {
    const reads = { count: 0 };
    const body = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          reads.count += 1;
          controller.close();
        },
      },
      { highWaterMark: 0 },
    );
    const fetcher = responding(new Response(body, { status: 200 }));
    await expect(
      brainConnectionOf({
        session: SESSION,
        fetcher,
        transferTimeout: MEDIA_TRANSFER_TIMEOUT,
        answerPolicy: ANSWER_POLICY,
      }).media.putSingle({
        sha256: 'a'.repeat(64),
        mime: 'text/plain',
        bytes: new Uint8Array(1),
      }),
    ).resolves.toBeUndefined();
    expect(reads.count).toBe(0);
  });

  it('names the status alone when the server sent no body', async () => {
    expect(await failureOf({ fetcher: serverErrorWith({ body: '' }) })).toBe('Server answered 500');
  });

  it('carries the server message on one line', async () => {
    expect(await failureOf({ fetcher: serverErrorWith({ body: 'media type\n   is not accepted' }) })).toBe(
      `${PREFIX}media type is not accepted`,
    );
  });

  it('bounds a long server message', async () => {
    const message = await failureOf({ fetcher: serverErrorWith({ body: 'x'.repeat(SERVER_DETAIL_MAX_CHARACTERS * 3) }) });
    expect(message).toBe(`${PREFIX}${'x'.repeat(SERVER_DETAIL_MAX_CHARACTERS)}`);
  });

  it('never echoes a bearer token or an access token the server sent back', async () => {
    const message = await failureOf({ fetcher: serverErrorWith({ body: `refused Bearer ${ACCESS_TOKEN} and ${ACCESS_TOKEN}` }) });
    expect(message).toBe(`${PREFIX}refused [redacted] and [redacted]`);
    expect(message).not.toContain(ACCESS_TOKEN);
  });
});

describe('brainConnectionOf tool errors', () => {
  function toolFailureOf({ text }: { text: string }): Promise<string> {
    return failureOf({ fetcher: answeringWith(textResult(text, true)) });
  }

  it('redacts a token of any owner id in a tool error, not only a UUID one', async () => {
    const message = await toolFailureOf({ text: `refused ${SHORT_OWNER_TOKEN}` });
    expect(message).toBe('refused [redacted]');
    expect(message).not.toContain(SHORT_OWNER_TOKEN);
  });

  it('redacts a bearer token in a tool error', async () => {
    expect(await toolFailureOf({ text: `refused Bearer ${ACCESS_TOKEN}` })).toBe('refused [redacted]');
  });

  it('bounds a long tool error the same way as a server error', async () => {
    const message = await toolFailureOf({ text: 'x'.repeat(SERVER_DETAIL_MAX_CHARACTERS * 3) });
    expect(message).toBe('x'.repeat(SERVER_DETAIL_MAX_CHARACTERS));
  });
});
