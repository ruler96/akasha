import {
  EVENT_DATA_PREFIX,
  EVENT_STREAM_TYPE,
  MCP_ACCEPT_HEADER,
  SERVER_ORIGIN,
  UNTRUSTED_CLOSING_TAG,
  UNTRUSTED_OPENING_TAG,
  UNTRUSTED_TAG_END,
} from './constants';

import type { E2ePorts } from './ports';
const MCP_ROUTE = '/mcp';

type ProtocolResponse = { result: { isError?: boolean; content: { text: string }[] } };

export type ToolOutcome = { isError: boolean; texts: string[] };

async function protocolBodyOf({ response }: { response: Response }): Promise<ProtocolResponse> {
  const text = await response.text();
  const contentType = response.headers.get('content-type');
  const isEventStream = contentType !== null && contentType.includes(EVENT_STREAM_TYPE);
  if (!isEventStream) return JSON.parse(text);
  const dataLine = text.split('\n').find((line) => line.startsWith(EVENT_DATA_PREFIX));
  if (dataLine === undefined) throw new Error(`Event stream without data: ${text}`);
  return JSON.parse(dataLine.slice(EVENT_DATA_PREFIX.length));
}

export async function callTool({
  token,
  name,
  args,
  origin = SERVER_ORIGIN,
  ports,
}: {
  token: string;
  name: string;
  args: Record<string, unknown>;
  origin?: string;
  ports: E2ePorts;
}): Promise<ToolOutcome> {
  const response = await ports.fetcher(`${origin}${MCP_ROUTE}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: MCP_ACCEPT_HEADER, authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  });
  if (!response.ok) throw new Error(`MCP answered ${response.status} to ${name}`);
  const { result } = await protocolBodyOf({ response });
  return { isError: result.isError === true, texts: result.content.map((block) => block.text) };
}

function unwrapped({ text }: { text: string }): string {
  const opening = text.indexOf(UNTRUSTED_OPENING_TAG);
  if (opening < 0) return text;
  const start = text.indexOf(UNTRUSTED_TAG_END, opening) + UNTRUSTED_TAG_END.length;
  return text.slice(start, text.lastIndexOf(UNTRUSTED_CLOSING_TAG));
}

function contentOf<Shape>({ outcome }: { outcome: ToolOutcome }): Shape {
  const [first] = outcome.texts;
  if (first === undefined) throw new Error('Tool answered without content');
  if (outcome.isError) throw new Error(`Tool failed: ${first}`);
  return JSON.parse(unwrapped({ text: first })) as Shape;
}

export async function contentOfCall<Shape>({
  token,
  name,
  args,
  origin,
  ports,
}: {
  token: string;
  name: string;
  args: Record<string, unknown>;
  origin?: string;
  ports: E2ePorts;
}): Promise<Shape> {
  return contentOf<Shape>({ outcome: await callTool({ token, name, args, origin, ports }) });
}
