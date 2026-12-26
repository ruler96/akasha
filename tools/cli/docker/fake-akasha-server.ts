import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { ExportRecordKind, HTTP_NOT_FOUND_STATUS_CODE, Tool } from '@akasha/core';
import { statusText } from '../test/fakes/fake-auth-server';
import { createFakeImportServer } from '../test/fakes/fake-import-server';
import { createFakeMoveServer } from '../test/fakes/fake-move-server';
import { createFakeNotImportedServer } from '../test/fakes/fake-not-imported-server';
import { createFakeServer, FAKE_RECORDS } from '../test/fakes/fake-server';
import { createFakeVerifyServer } from '../test/fakes/fake-verify-server';
import type { ExportedRecord, Fetcher } from '@akasha/client';
import { createHash } from 'node:crypto';
import { nodeEnvironmentOf } from '../src/adapters/node-adapters';

const MEDIA_PATH_SEGMENT = '/media/';
const MCP_PATH = '/mcp';
const VERIFY_PAGE_COUNT = 200;
const HOST_NAME = 'akasha-fake';

function requiredVariable({ name }: { name: string }): string {
  const value = nodeEnvironmentOf().valueOf({ name });
  if (value === null) throw new Error(`${name} is not set`);
  return value;
}

function numberVariable({ name }: { name: string }): number {
  return Number(requiredVariable({ name }));
}

function optionalNumberVariable({ name }: { name: string }): number | null {
  const value = requiredVariable({ name });
  return value.length === 0 ? null : Number(value);
}

const IS_NON_JSON = requiredVariable({ name: 'FAKE_AKASHA_NON_JSON' }) === 'true';
const DROPPED_IMPORT_BATCH = optionalNumberVariable({ name: 'FAKE_AKASHA_DROP_IMPORT_BATCH' });
const NON_JSON_BODY = '<html><body>maintenance</body></html>';
let importBatches = 0;

const importFake = createFakeImportServer({
  rateLimitedCalls: numberVariable({ name: 'FAKE_AKASHA_RATE_LIMITED_CALLS' }),
  retryAfter: requiredVariable({ name: 'FAKE_AKASHA_RETRY_AFTER' }) || null,
  delayMilliseconds: numberVariable({ name: 'FAKE_AKASHA_DELAY_MILLISECONDS' }),
  failPartNumberOnce: optionalNumberVariable({ name: 'FAKE_AKASHA_FAIL_PART_ONCE' }),
  expireAfterBatches: optionalNumberVariable({ name: 'FAKE_AKASHA_EXPIRE_AFTER_BATCHES' }),
});
const LARGE_MEDIA_FILL = 'a';
const LARGE_MEDIA_SOURCE = 'large-source';
const LARGE_MEDIA_MIME = 'application/octet-stream';
const largeMediaBytes = optionalNumberVariable({ name: 'FAKE_AKASHA_LARGE_MEDIA_BYTES' });
const isCorruptMedia = requiredVariable({ name: 'FAKE_AKASHA_CORRUPT_MEDIA' }) === 'true';
const largeMediaSha = largeMediaBytes === null ? null : createHash('sha256').update(LARGE_MEDIA_FILL.repeat(largeMediaBytes)).digest('hex');
const largeMediaRecords: ExportedRecord[] =
  largeMediaBytes === null || largeMediaSha === null
    ? []
    : [
        {
          record: ExportRecordKind.SourceMedia,
          sourceId: LARGE_MEDIA_SOURCE,
          sha256: largeMediaSha,
          mime: LARGE_MEDIA_MIME,
          size: largeMediaBytes,
        },
      ];
const largeMediaServed: Record<string, string> =
  largeMediaBytes === null || largeMediaSha === null
    ? {}
    : { [largeMediaSha]: (isCorruptMedia ? 'b' : LARGE_MEDIA_FILL).concat(LARGE_MEDIA_FILL.repeat(largeMediaBytes - 1)) };
const notImportedFake = createFakeNotImportedServer();
const exportFake = createFakeServer({ records: [...FAKE_RECORDS, ...largeMediaRecords], media: largeMediaServed });
const verifyFake = createFakeVerifyServer({
  pages: Array.from({ length: VERIFY_PAGE_COUNT }, () => ({ sources: 2, nextCursor: null })),
});
const moveFake = createFakeMoveServer();
const statusFetcher: Fetcher = async () =>
  Response.json({ jsonrpc: '2.0', id: 1, result: { isError: false, content: [{ type: 'text', text: statusText() }] } });

function readBody({ request }: { request: IncomingMessage }): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => resolve(Buffer.concat(chunks)));
    request.on('error', reject);
  });
}

function fetcherOf({ method, path, body }: { method: string | undefined; path: string; body: Buffer }): Fetcher {
  if (method === 'GET' && path.includes(MEDIA_PATH_SEGMENT)) return exportFake.fetcher;
  if (path.includes(MEDIA_PATH_SEGMENT)) return importFake.fetcher;
  if (!path.endsWith(MCP_PATH)) return async () => new Response('not found', { status: HTTP_NOT_FOUND_STATUS_CODE });
  const { params } = JSON.parse(body.toString('utf8')) as { params: { name: string } };
  if (params.name === Tool.Status) return statusFetcher;
  if (params.name === Tool.ExportRecords) return exportFake.fetcher;
  if (params.name === Tool.VerifySources) return verifyFake.fetcher;
  if (params.name === Tool.MoveSources) return moveFake.fetcher;
  if (params.name === Tool.RecordNotImported) return notImportedFake;
  return importFake.fetcher;
}

function isDroppedImportBatch({ path, body }: { path: string; body: Buffer }): boolean {
  if (!path.endsWith(MCP_PATH)) return false;
  const { params } = JSON.parse(body.toString('utf8')) as { params: { name: string } };
  if (params.name !== Tool.ImportSources) return false;
  importBatches += 1;
  return importBatches === DROPPED_IMPORT_BATCH;
}

async function handle({ request, response }: { request: IncomingMessage; response: ServerResponse }): Promise<void> {
  const body = await readBody({ request });
  if (request.url === undefined) throw new Error('request has no path');
  const path = request.url;
  if (path.endsWith(MCP_PATH) && IS_NON_JSON) {
    response.writeHead(200, { 'content-type': 'text/html' });
    response.end(NON_JSON_BODY);
    return;
  }
  if (isDroppedImportBatch({ path, body })) {
    request.socket.destroy();
    return;
  }
  const init = {
    method: request.method,
    headers: Object.entries(request.headers).flatMap(([key, value]) => (typeof value === 'string' ? [[key, value]] : [])),
    body: body.length === 0 ? undefined : body,
  } as RequestInit;
  const answer = await fetcherOf({ method: request.method, path, body })(`https://${HOST_NAME}${path}`, init);
  response.writeHead(answer.status, Object.fromEntries(answer.headers));
  response.end(Buffer.from(await answer.arrayBuffer()));
}

createServer(
  { cert: readFileSync(requiredVariable({ name: 'FAKE_AKASHA_CERT' })), key: readFileSync(requiredVariable({ name: 'FAKE_AKASHA_KEY' })) },
  (request, response) => {
    handle({ request, response }).catch((error: unknown) => {
      response.writeHead(500);
      response.end(error instanceof Error ? error.message : String(error));
    });
  },
).listen(numberVariable({ name: 'FAKE_AKASHA_PORT' }), () => process.stdout.write('fake akasha listening\n'));
