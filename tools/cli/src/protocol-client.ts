import { Tool } from '@akasha/core';
import { z } from 'zod';
import {
  BATCH_REQUEST_TIMEOUT_MILLISECONDS,
  REQUEST_TIMEOUT_MILLISECONDS,
  TAG_LINE_END,
  UNTRUSTED_CLOSING_TAG,
  UNTRUSTED_NOTICE,
  UNTRUSTED_OPENING_TAG,
} from './auth-constants';
import {
  ACCESS_TOKEN_PATTERN,
  BEARER_TOKEN_PATTERN,
  EVENT_DATA_PREFIX,
  EVENT_STREAM_TYPE,
  HTTP_UNAUTHORIZED,
  LINE_SEPARATOR,
  MCP_ACCEPT_HEADER,
  REDACTED_TEXT,
  SERVER_DETAIL_MAX_CHARACTERS,
} from './constants';
import { bodyTextOf, parseJson } from './provider-fetch';
import { requestSignal } from './request-signal';
import type { Session } from './session';

export type TimedRequestInit = RequestInit & { timeoutMilliseconds?: number };

export type Fetcher = (input: Parameters<typeof fetch>[0], init?: TimedRequestInit) => Promise<Response>;

export class AuthenticationExpiredError extends Error {
  constructor() {
    super(
      `Server answered ${HTTP_UNAUTHORIZED}: the token was rejected or has expired; run akasha login (or set a fresh AKASHA_TOKEN) and run the same command again`,
    );
  }
}

const BATCH_TOOLS: string[] = [Tool.ImportSources, Tool.RestoreRecords, Tool.ExportRecords, Tool.AttachMedia];

const protocolResponseSchema = z.object({
  result: z.object({ isError: z.boolean().optional(), content: z.array(z.object({ text: z.string() })).min(1) }),
});

function detailOf({ text }: { text: string }): string {
  const oneLine = text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(BEARER_TOKEN_PATTERN, REDACTED_TEXT)
    .replace(ACCESS_TOKEN_PATTERN, REDACTED_TEXT);
  return oneLine.slice(0, SERVER_DETAIL_MAX_CHARACTERS);
}

export async function assertAnswered({ response }: { response: Response }): Promise<void> {
  if (response.status === HTTP_UNAUTHORIZED) throw new AuthenticationExpiredError();
  if (response.ok) return;
  const detail = detailOf({ text: await bodyTextOf({ response }) });
  throw new Error(detail.length === 0 ? `Server answered ${response.status}` : `Server answered ${response.status}: ${detail}`);
}

export async function protocolBodyOf({ response }: { response: Response }): Promise<unknown> {
  const text = await bodyTextOf({ response });
  const contentType = response.headers.get('content-type');
  const isEventStream = contentType !== null && contentType.includes(EVENT_STREAM_TYPE);
  if (!isEventStream) return parseJson({ text });
  const dataLine = text.split(LINE_SEPARATOR).find((line) => line.startsWith(EVENT_DATA_PREFIX));
  if (dataLine === undefined) throw new Error('Server answered with an event stream without data');
  return parseJson({ text: dataLine.slice(EVENT_DATA_PREFIX.length) });
}

export function untrustedContentOf({ text }: { text: string }): string {
  const opening = text.indexOf(UNTRUSTED_OPENING_TAG);
  if (opening < 0) throw new Error('Server answered without its content block');
  const start = text.indexOf(TAG_LINE_END, opening) + TAG_LINE_END.length;
  return text.slice(start, text.lastIndexOf(UNTRUSTED_CLOSING_TAG));
}

export async function callToolText({
  session,
  fetcher,
  name,
  toolArguments,
}: {
  session: Session;
  fetcher: Fetcher;
  name: string;
  toolArguments: Record<string, unknown>;
}): Promise<string> {
  const timeoutMilliseconds = BATCH_TOOLS.includes(name) ? BATCH_REQUEST_TIMEOUT_MILLISECONDS : REQUEST_TIMEOUT_MILLISECONDS;
  const response = await fetcher(session.serverUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: MCP_ACCEPT_HEADER, authorization: `Bearer ${session.token}` },
    signal: requestSignal({ timeoutMilliseconds }),
    timeoutMilliseconds,
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: toolArguments } }),
  });
  await assertAnswered({ response });
  const { result } = protocolResponseSchema.parse(await protocolBodyOf({ response }));
  const [first] = result.content;
  if (first === undefined) throw new Error('Server answered without content');
  if (result.isError === true) throw new Error(detailOf({ text: first.text }));
  return first.text;
}

export async function callTool<Schema extends z.ZodType>({
  session,
  fetcher,
  name,
  toolArguments,
  answer,
}: {
  session: Session;
  fetcher: Fetcher;
  name: string;
  toolArguments: Record<string, unknown>;
  answer: Schema;
}): Promise<z.infer<Schema>> {
  const text = await callToolText({ session, fetcher, name, toolArguments });
  const content = text.startsWith(UNTRUSTED_NOTICE) ? untrustedContentOf({ text }) : text;
  return answer.parse(JSON.parse(content));
}
