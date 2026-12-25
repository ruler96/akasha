import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { z } from 'zod';
import {
  BAD_REQUEST_STATUS,
  JSON_CONTENT_TYPE,
  LOOPBACK_ADDRESS,
  OK_STATUS,
  ProxyRoute,
  SERVER_ERROR_STATUS,
  TraceHeader,
} from './constants';
import type { FileSystem } from '@akasha/core';
import type { Gateway } from './gateway';
import { sourceIdsOfCall } from './tool-results';
import { createTraceLog } from './trace-log';

const proxyRequestSchema = z.object({ tool: z.string().min(1), args: z.record(z.string(), z.unknown()).default({}) });

const INVALID_REQUEST_MESSAGE =
  'proxy: send valid JSON like {"tool":"search","args":{"terms":["..."]}}; put args in a file and use -d @file';

function headerOf({ request, name }: { request: IncomingMessage; name: TraceHeader }): string | null {
  const value = request.headers[name];
  if (typeof value === 'string') return value;
  return null;
}

async function bodyOf({ request }: { request: IncomingMessage }): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

function answer({ response, status, body }: { response: ServerResponse; status: number; body: string }): void {
  response.writeHead(status, { 'content-type': JSON_CONTENT_TYPE });
  response.end(body);
}

function parseRequest({ text }: { text: string }): z.infer<typeof proxyRequestSchema> | null {
  try {
    const parsed = proxyRequestSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function createTraceProxy({
  fileSystem,
  gateway,
  logPath,
  clock,
}: {
  fileSystem: FileSystem;
  gateway: Gateway;
  logPath: string;
  clock: () => number;
}): Server {
  const log = createTraceLog({ fileSystem, path: logPath });

  async function handleTools({ response }: { response: ServerResponse }): Promise<void> {
    answer({ response, status: OK_STATUS, body: JSON.stringify(await gateway.listTools()) });
  }

  async function handleCall({
    request,
    response,
    text,
  }: {
    request: IncomingMessage;
    response: ServerResponse;
    text: string;
  }): Promise<void> {
    const call = parseRequest({ text });
    if (call === null) return answer({ response, status: BAD_REQUEST_STATUS, body: JSON.stringify({ error: INVALID_REQUEST_MESSAGE }) });
    const started = clock();
    const traced = {
      agent: headerOf({ request, name: TraceHeader.Agent }),
      question: headerOf({ request, name: TraceHeader.Question }),
      tool: call.tool,
      args: call.args,
    };
    try {
      const reply = await gateway.callTool({ tool: call.tool, args: call.args });
      const body = JSON.stringify(reply.body);
      const sourceIds = sourceIdsOfCall({ tool: call.tool, text: reply.text, isError: reply.isError });
      await log.append({
        ...traced,
        at: new Date(started).toISOString(),
        sourceIds,
        bytes: Buffer.byteLength(body),
        milliseconds: clock() - started,
        status: OK_STATUS,
      });
      answer({ response, status: OK_STATUS, body });
    } catch (error) {
      await log.append({
        ...traced,
        at: new Date(started).toISOString(),
        sourceIds: [],
        bytes: 0,
        milliseconds: clock() - started,
        status: SERVER_ERROR_STATUS,
      });
      throw error;
    }
  }

  return createServer(async (request, response) => {
    try {
      if (request.url === ProxyRoute.Tools) return await handleTools({ response });
      return await handleCall({ request, response, text: await bodyOf({ request }) });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      answer({ response, status: SERVER_ERROR_STATUS, body: JSON.stringify({ error: `proxy: ${message}` }) });
    }
  });
}

export function listenOnLoopback({ server, port }: { server: Server; port: number }): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, LOOPBACK_ADDRESS, () => {
      const address = server.address();
      if (address === null || typeof address === 'string') return reject(new Error('Proxy did not bind a port'));
      resolve(address.port);
    });
  });
}
