import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { nodeHttpsListener } from '@akasha/loopback-listener-adapters/adapters/https-listener-adapter';
import {
  ExportRecordKind,
  HTTP_NOT_FOUND_STATUS_CODE,
  HTTP_OK_STATUS_CODE,
  HTTP_SERVER_ERROR_STATUS_CODE,
  HttpsReplyKind,
  SymlinkPolicy,
  Tool,
  type HttpsReply,
  type HttpsRequest,
} from '@akasha/core';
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

function fetcherOf({ method, path, body }: { method: string; path: string; body: Uint8Array }): Fetcher {
  if (method === 'GET' && path.includes(MEDIA_PATH_SEGMENT)) return exportFake.fetcher;
  if (path.includes(MEDIA_PATH_SEGMENT)) return importFake.fetcher;
  if (!path.endsWith(MCP_PATH)) return async () => new Response('not found', { status: HTTP_NOT_FOUND_STATUS_CODE });
  const { params } = JSON.parse(new TextDecoder().decode(body)) as { params: { name: string } };
  if (params.name === Tool.Status) return statusFetcher;
  if (params.name === Tool.ExportRecords) return exportFake.fetcher;
  if (params.name === Tool.VerifySources) return verifyFake.fetcher;
  if (params.name === Tool.MoveSources) return moveFake.fetcher;
  if (params.name === Tool.RecordNotImported) return notImportedFake;
  return importFake.fetcher;
}

function isDroppedImportBatch({ path, body }: { path: string; body: Uint8Array }): boolean {
  if (!path.endsWith(MCP_PATH)) return false;
  const { params } = JSON.parse(new TextDecoder().decode(body)) as { params: { name: string } };
  if (params.name !== Tool.ImportSources) return false;
  importBatches += 1;
  return importBatches === DROPPED_IMPORT_BATCH;
}

async function handle({ method, path, headers, body }: HttpsRequest): Promise<HttpsReply> {
  if (path.endsWith(MCP_PATH) && IS_NON_JSON) {
    return {
      kind: HttpsReplyKind.Answer,
      status: HTTP_OK_STATUS_CODE,
      headers: { 'content-type': 'text/html' },
      body: new TextEncoder().encode(NON_JSON_BODY),
    };
  }
  if (isDroppedImportBatch({ path, body })) return { kind: HttpsReplyKind.Drop };
  const init = {
    method,
    headers: Object.entries(headers),
    body: body.length === 0 ? undefined : body,
  } as RequestInit;
  const answer = await fetcherOf({ method, path, body })(`https://${HOST_NAME}${path}`, init);
  return {
    kind: HttpsReplyKind.Answer,
    status: answer.status,
    headers: Object.fromEntries(answer.headers),
    body: new Uint8Array(await answer.arrayBuffer()),
  };
}

async function guardedHandle(request: HttpsRequest): Promise<HttpsReply> {
  return handle(request).catch((error: unknown) => ({
    kind: HttpsReplyKind.Answer,
    status: HTTP_SERVER_ERROR_STATUS_CODE,
    headers: {},
    body: new TextEncoder().encode(error instanceof Error ? error.message : String(error)),
  }));
}

const fileSystem = nodeFileSystemOf();

async function startFakeServer(): Promise<void> {
  await nodeHttpsListener()({
    tls: {
      certificate: await fileSystem.readText({ path: requiredVariable({ name: 'FAKE_AKASHA_CERT' }), symlinkPolicy: SymlinkPolicy.Follow }),
      privateKey: await fileSystem.readText({ path: requiredVariable({ name: 'FAKE_AKASHA_KEY' }), symlinkPolicy: SymlinkPolicy.Follow }),
    },
    port: numberVariable({ name: 'FAKE_AKASHA_PORT' }),
    onRequest: guardedHandle,
  });
  process.stdout.write('fake akasha listening\n');
}

void startFakeServer();
