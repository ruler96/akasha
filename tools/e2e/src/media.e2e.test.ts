import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { connect as openSocket } from 'node:net';
import { tmpdir } from 'node:os';
import { AgentRole } from '@akasha/core';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enrollPasskey, openBrowser } from './browser';
import type { SignedInBrowser } from './types/browser.types';
import { DIRECTORY_PREFIX, SERVER_ORIGIN } from './constants';
import { createInvite } from './invite';
import { connect } from './oauth';
import type { Connection } from './types/oauth.types';
import { e2ePortsOf } from './e2e-ports';
import { migrateDatabase, AiMode, startServer } from './server';
import type { RunningServerHandle } from './types/server.types';

const fileSystem = nodeFileSystemOf();

const OPERATOR_TOKEN = randomUUID();
const OPERATOR_ROUTE = '/operator/owner-deletion';
const MEDIA_ROUTE = '/mcp/media';
const PART_BYTES = 5 * 1024 * 1024;
const TAIL_BYTES = 4321;
const MIME = 'text/plain';
const SIMPLE_BYTES = new TextEncoder().encode('Synthetic note for the media end-to-end check');
const HTTP_STATUS_LINE = /^HTTP\/1\.1 (\d{3})/;
const HTTP_LINE_BREAK = '\r\n';

let directory: string;
let server: RunningServerHandle;
let browser: SignedInBrowser;
let owner: Connection;
let ownerId: string;
let displayName: string;

function shaOf({ bytes }: { bytes: Uint8Array }): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function bearerOf({ token }: { token: string }): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

function mediaUrl({ sha256 }: { sha256: string }): string {
  return `${SERVER_ORIGIN}${MEDIA_ROUTE}/${sha256}`;
}

function randomBytesOf({ length }: { length: number }): Uint8Array<ArrayBuffer> {
  return new Uint8Array(randomBytes(length));
}

async function storeSimple({ token, bytes }: { token: string; bytes: Uint8Array<ArrayBuffer> }): Promise<Response> {
  return fetch(mediaUrl({ sha256: shaOf({ bytes }) }), {
    method: 'PUT',
    headers: { ...bearerOf({ token }), 'content-type': MIME },
    body: bytes,
  });
}

function statusOf({ received }: { received: string }): number | null {
  const match = HTTP_STATUS_LINE.exec(received);
  if (match === null) return null;
  return Number(match[1]);
}

async function shortUploadStatusOf({
  token,
  bytes,
  declaredLength,
}: {
  token: string;
  bytes: Uint8Array<ArrayBuffer>;
  declaredLength: number;
}): Promise<number | null> {
  const url = new URL(mediaUrl({ sha256: shaOf({ bytes }) }));
  return new Promise((resolve, reject) => {
    const socket = openSocket({ host: url.hostname, port: Number(url.port) });
    let received = '';
    socket.on('data', (chunk: Buffer) => {
      received += chunk.toString('latin1');
    });
    socket.on('error', reject);
    socket.on('close', () => resolve(statusOf({ received })));
    socket.write(
      [
        `PUT ${url.pathname} HTTP/1.1`,
        `Host: ${url.host}`,
        `authorization: Bearer ${token}`,
        `content-type: ${MIME}`,
        `content-length: ${declaredLength}`,
        'connection: close',
        '',
        '',
      ].join(HTTP_LINE_BREAK),
    );
    socket.end(Buffer.from(bytes));
  });
}

async function storeMultipart({ token, bytes }: { token: string; bytes: Uint8Array<ArrayBuffer> }): Promise<Response> {
  const base = `${mediaUrl({ sha256: shaOf({ bytes }) })}/uploads`;
  const created = (await (await fetch(base, { method: 'POST', headers: { ...bearerOf({ token }), 'content-type': MIME } })).json()) as {
    uploadId: string;
  };
  const halves = [bytes.subarray(0, PART_BYTES), bytes.subarray(PART_BYTES)];
  const parts: { partNumber: number; etag: string }[] = [];
  for (const [index, half] of halves.entries()) {
    const response = await fetch(`${base}/${created.uploadId}/${index + 1}`, { method: 'PUT', headers: bearerOf({ token }), body: half });
    parts.push((await response.json()) as { partNumber: number; etag: string });
  }
  return fetch(`${base}/${created.uploadId}/complete`, {
    method: 'POST',
    headers: { ...bearerOf({ token }), 'content-type': 'application/json' },
    body: JSON.stringify({ parts }),
  });
}

beforeAll(async () => {
  directory = await fileSystem.makeTemporaryDirectory({ parent: tmpdir(), prefix: DIRECTORY_PREFIX });
  migrateDatabase({ directory });
  server = await startServer({ directory, variables: { OPERATOR_TOKEN }, ai: AiMode.Local });
  browser = await openBrowser();
  const mcpAddress = await enrollPasskey({ page: browser.page, inviteAddress: await createInvite({ directory, label: 'e2e media' }) });
  expect(mcpAddress).toBe(`${SERVER_ORIGIN}/mcp`);
  owner = await connect({ page: browser.page, role: AgentRole.Owner });
  const [row] = e2ePortsOf({ directory }).directoryInspection.ownerRows();
  if (row === undefined) throw new Error('No owner row after enrolment');
  ownerId = row.id;
  displayName = row.display_name;
});

afterAll(async () => {
  await browser.browser.close();
  await server.stop();
  await fileSystem.removeTree({ path: directory });
});

describe('media upload, read and owner deletion', () => {
  it('stores a simple upload and serves the same bytes back', async () => {
    const stored = await storeSimple({ token: owner.accessToken, bytes: SIMPLE_BYTES });
    expect(stored.status).toBe(200);
    const served = await fetch(mediaUrl({ sha256: shaOf({ bytes: SIMPLE_BYTES }) }), { headers: bearerOf({ token: owner.accessToken }) });
    expect(served.status).toBe(200);
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(SIMPLE_BYTES);
  });

  it('stores a multipart upload in parts and serves the assembled bytes back', async () => {
    const bytes = new Uint8Array([...randomBytesOf({ length: PART_BYTES }), ...randomBytesOf({ length: TAIL_BYTES })]);
    const completed = await storeMultipart({ token: owner.accessToken, bytes });
    expect(completed.status).toBe(200);
    const served = await fetch(mediaUrl({ sha256: shaOf({ bytes }) }), { headers: bearerOf({ token: owner.accessToken }) });
    expect(shaOf({ bytes: new Uint8Array(await served.arrayBuffer()) })).toBe(shaOf({ bytes }));
  });

  it('refuses an upload shorter than its declared length over HTTP and stores nothing', async () => {
    const bytes = randomBytesOf({ length: TAIL_BYTES });
    const status = await shortUploadStatusOf({ token: owner.accessToken, bytes, declaredLength: bytes.length + 5 });
    expect(status).not.toBeNull();
    expect(status).toBeGreaterThanOrEqual(400);
    const served = await fetch(mediaUrl({ sha256: shaOf({ bytes }) }), { headers: bearerOf({ token: owner.accessToken }) });
    expect(served.status).toBe(404);
  });

  it('deletes the owner, sweeping both stored objects under the owner prefix, and the owner is gone afterwards', async () => {
    e2ePortsOf({ directory }).directoryInspection.suspendOwner({ ownerId, suspendedAt: '2026-12-21T12:00:00.000Z' });
    const operatorHeaders = { ...bearerOf({ token: OPERATOR_TOKEN }), 'content-type': 'application/json' };
    const deletion = await fetch(`${SERVER_ORIGIN}${OPERATOR_ROUTE}`, {
      method: 'POST',
      headers: operatorHeaders,
      body: JSON.stringify({ ownerId, mode: 'delete', confirmation: displayName }),
    });
    expect(deletion.status).toBe(200);
    const deleted = (await deletion.json()) as { counts: { storedObjects: number } };
    expect(deleted.counts.storedObjects).toBe(2);
    const again = await fetch(`${SERVER_ORIGIN}${OPERATOR_ROUTE}`, {
      method: 'POST',
      headers: operatorHeaders,
      body: JSON.stringify({ ownerId, mode: 'plan', confirmation: displayName }),
    });
    expect(again.status).toBe(404);
  });
});
