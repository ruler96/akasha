import { z } from 'zod';
import { ProxyRoute, TraceHeader } from './constants';
import { HTTP_BAD_GATEWAY_STATUS_CODE, HTTP_BAD_REQUEST_STATUS_CODE, HTTP_OK_STATUS_CODE } from '@akasha/core';
import type { FileSystem, LoopbackReply, LoopbackRequest } from '@akasha/core';

import { sourceIdsOfCall } from './tool-results';
import { createTraceLog } from './trace-log';
import type { Gateway } from './types/gateway.types';

const proxyRequestSchema = z.object({ tool: z.string().min(1), args: z.record(z.string(), z.unknown()).default({}) });

const INVALID_REQUEST_MESSAGE =
  'proxy: send valid JSON like {"tool":"search","args":{"terms":["..."]}}; put args in a file and use -d @file';

function answer({ status, body }: { status: number; body: string }): LoopbackReply {
  return { status, text: body };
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
}): (request: LoopbackRequest) => Promise<LoopbackReply> {
  const log = createTraceLog({ fileSystem, path: logPath });

  async function handleTools(): Promise<LoopbackReply> {
    return answer({ status: HTTP_OK_STATUS_CODE, body: JSON.stringify(await gateway.listTools()) });
  }

  async function handleCall({ request }: { request: LoopbackRequest }): Promise<LoopbackReply> {
    const call = parseRequest({ text: request.text });
    if (call === null) return answer({ status: HTTP_BAD_REQUEST_STATUS_CODE, body: JSON.stringify({ error: INVALID_REQUEST_MESSAGE }) });
    const started = clock();
    const traced = {
      agent: request.headerOf(TraceHeader.Agent),
      question: request.headerOf(TraceHeader.Question),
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
        status: HTTP_OK_STATUS_CODE,
      });
      return answer({ status: HTTP_OK_STATUS_CODE, body });
    } catch (error) {
      await log.append({
        ...traced,
        at: new Date(started).toISOString(),
        sourceIds: [],
        bytes: 0,
        milliseconds: clock() - started,
        status: HTTP_BAD_GATEWAY_STATUS_CODE,
      });
      throw error;
    }
  }

  return async (request) => {
    try {
      if (request.url.pathname === ProxyRoute.Tools) return await handleTools();
      return await handleCall({ request });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return answer({ status: HTTP_BAD_GATEWAY_STATUS_CODE, body: JSON.stringify({ error: `proxy: ${message}` }) });
    }
  };
}
