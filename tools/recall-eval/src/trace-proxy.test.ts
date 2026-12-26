import { join } from 'node:path';
import { Tool, type LoopbackReply, type LoopbackRequest } from '@akasha/core';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ProxyRoute } from './constants';
import { createFakeMcp, FAKE_ORIGIN } from './fake-mcp';
import { createGateway } from './gateway';
import { SOURCES } from './fixtures';
import { staticTokenSource } from './token-source';
import { traceEntrySchema } from './trace-log';
import { createTraceProxy } from './trace-proxy';
import { fakeAnswerReader } from '../test/fakes/fake-answer-reader';
import { workspaceOf } from '../test/workspace';

const PRIVATE_FILE_MODE = 0o600;

let workspace: string;
let logPath: string;
let proxy: (request: LoopbackRequest) => Promise<LoopbackReply>;

async function startProxy({ isCompact = false, token = 'stale' }: { isCompact?: boolean; token?: string }): Promise<void> {
  const fake = createFakeMcp({ sources: SOURCES, isCompact });
  const gateway = createGateway({
    origin: FAKE_ORIGIN,
    tokenSource: staticTokenSource({ token }),
    fetcher: fake.fetcher,
    readAnswer: fakeAnswerReader,
  });
  proxy = createTraceProxy({ fileSystem, gateway, logPath, clock: Date.now });
}

function headerValueOf({ headers, name }: { headers: Record<string, string>; name: string }): string | null {
  const [match] = Object.entries(headers).filter(([key]) => key === name);
  return match === undefined ? null : match[1];
}

function requestOf({
  path = '/',
  body = '',
  headers = {},
}: {
  path?: string;
  body?: string;
  headers?: Record<string, string>;
}): LoopbackRequest {
  return {
    method: 'POST',
    url: new URL(path, 'http://127.0.0.1'),
    headerOf: (name) => headerValueOf({ headers, name }),
    text: body,
    bytes: new TextEncoder().encode(body),
  };
}

async function post({ body, headers = {} }: { body: string; headers?: Record<string, string> }): Promise<LoopbackReply> {
  return proxy(requestOf({ body, headers }));
}

async function logged() {
  const text = await workspaceFiles.read({ path: logPath });
  return text
    .split('\n')
    .filter((line) => line.length > 0)
    .map((line) => traceEntrySchema.parse(JSON.parse(line)));
}

beforeEach(async () => {
  workspace = await workspaceFiles.create();
  logPath = join(workspace, 'trace.jsonl');
});

afterEach(async () => {
  await workspaceFiles.remove({ path: workspace });
});

const fileSystem = nodeFileSystemOf();
const workspaceFiles = workspaceOf({ fileSystem });

describe('trace proxy', () => {
  it('forwards a call, answers the protocol body and logs the labels, the args and the sources in order', async () => {
    await startProxy({});
    const response = await post({
      body: JSON.stringify({ tool: Tool.Search, args: { terms: ['apartment'], limit: 5 } }),
      headers: { 'x-agent': 'worker-1', 'x-question': 'FACT-01' },
    });
    const body = JSON.parse(response.text);
    expect(response.status).toBe(200);
    expect(body.result.content[0].text).toContain('source-mortgage');
    const [entry, ...rest] = await logged();
    expect(rest).toEqual([]);
    expect(entry).toMatchObject({
      agent: 'worker-1',
      question: 'FACT-01',
      tool: Tool.Search,
      args: { terms: ['apartment'], limit: 5 },
      sourceIds: ['source-mortgage', 'source-garden'],
      status: 200,
    });
    expect(entry?.bytes).toBeGreaterThan(0);
    expect(entry?.milliseconds).toBeGreaterThanOrEqual(0);
    expect(await workspaceFiles.permissionsOf({ path: logPath })).toBe(PRIVATE_FILE_MODE);
  });

  it('logs the source of a read and leaves the labels empty when the headers are missing', async () => {
    await startProxy({});
    await post({ body: JSON.stringify({ tool: Tool.ReadSource, args: { sourceId: 'source-trip', offset: 0, limit: 100 } }) });
    const [entry] = await logged();
    expect(entry).toMatchObject({ agent: null, question: null, tool: Tool.ReadSource, sourceIds: ['source-trip'] });
  });

  it('logs compact search results by their header lines', async () => {
    await startProxy({ isCompact: true });
    await post({ body: JSON.stringify({ tool: Tool.Search, args: { terms: ['apartment'], limit: 5 } }) });
    const [entry] = await logged();
    expect(entry?.sourceIds).toEqual(['source-mortgage', 'source-garden']);
  });

  it('answers an error for bad JSON and keeps serving', async () => {
    await startProxy({});
    const broken = await post({ body: '{"tool": "search", "args": {oops' });
    expect(broken.status).toBe(400);
    expect(JSON.parse(broken.text).error).toContain('proxy:');
    const missingTool = await post({ body: '{}' });
    expect(missingTool.status).toBe(400);
    const healthy = await post({ body: JSON.stringify({ tool: Tool.Search, args: { terms: ['hotel'], limit: 5 } }) });
    expect(healthy.status).toBe(200);
    expect(await logged()).toHaveLength(1);
  });

  it('answers 502 and logs the failure when the server refuses the token', async () => {
    await startProxy({ token: 'wrong' });
    const response = await post({
      body: JSON.stringify({ tool: Tool.Search, args: { terms: ['hotel'], limit: 5 } }),
      headers: { 'x-question': 'Q9' },
    });
    expect(response.status).toBe(502);
    const [entry] = await logged();
    expect(entry).toMatchObject({ question: 'Q9', status: 502, sourceIds: [] });
  });

  it('lists the tools without logging', async () => {
    await startProxy({});
    await workspaceFiles.write({ path: logPath, text: '' });
    const response = await proxy(requestOf({ path: ProxyRoute.Tools }));
    expect(JSON.parse(response.text).result.tools).toHaveLength(2);
    expect(await workspaceFiles.read({ path: logPath })).toBe('');
  });
});
