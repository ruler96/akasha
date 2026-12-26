import { createHash } from 'node:crypto';
import { testEnvironment, testWorker } from './adapters/test-worker';
import {
  AgentRole,
  ExportRecordKind,
  HTTP_BAD_REQUEST_STATUS_CODE,
  HTTP_FORBIDDEN_STATUS_CODE,
  HTTP_LENGTH_REQUIRED_STATUS_CODE,
  HTTP_NOT_FOUND_STATUS_CODE,
  HTTP_OK_STATUS_CODE,
  HTTP_PAYLOAD_TOO_LARGE_STATUS_CODE,
  HTTP_SERVICE_UNAVAILABLE_STATUS_CODE,
  HTTP_UNAUTHORIZED_STATUS_CODE,
  HTTP_UNPROCESSABLE_STATUS_CODE,
  MEDIA_MAX_BYTES,
  MediaType,
  Tool,
} from '@akasha/core';
import { describe, expect, it, vi } from 'vitest';
import { MEDIA_ROUTE } from '../src/constants';
import { mediaKeyOf } from '../src/media-key';
import { withBrainPorts } from './adapters/brain';
import { BrainTable } from './enums';
import { callTool, obtainToken, ORIGIN_ADDRESS, toolContent, toolError } from './client';
import { createOwner, primaryOwner, type TestOwner } from './owners';

type Exported = { records: ({ record: ExportRecordKind } & Record<string, unknown>)[]; nextCursor: string | null };

const BYTES = new TextEncoder().encode('fake image bytes of a whiteboard');
const PNG = 'image/png';
const STATUS = {
  ok: HTTP_OK_STATUS_CODE,
  badRequest: HTTP_BAD_REQUEST_STATUS_CODE,
  unauthorized: HTTP_UNAUTHORIZED_STATUS_CODE,
  forbidden: HTTP_FORBIDDEN_STATUS_CODE,
  notFound: HTTP_NOT_FOUND_STATUS_CODE,
  lengthRequired: HTTP_LENGTH_REQUIRED_STATUS_CODE,
  tooLarge: HTTP_PAYLOAD_TOO_LARGE_STATUS_CODE,
  mismatch: HTTP_UNPROCESSABLE_STATUS_CODE,
  unavailable: HTTP_SERVICE_UNAVAILABLE_STATUS_CODE,
};

function shaOf({ bytes }: { bytes: Uint8Array }): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function mediaUrl({ sha256 }: { sha256: string }): string {
  return `${ORIGIN_ADDRESS}${MEDIA_ROUTE}/${sha256}`;
}

async function tokenOf({ owner, role = AgentRole.Owner }: { owner: TestOwner; role?: AgentRole }): Promise<string> {
  return (await obtainToken({ owner, role })).access_token;
}

function put({
  token,
  sha256,
  bytes,
  mime = PNG,
  contentLength = String(bytes.length),
}: {
  token: string | null;
  sha256: string;
  bytes: Uint8Array<ArrayBuffer>;
  mime?: string;
  contentLength?: string | null;
}): Promise<Response> {
  const authorization: Record<string, string> = token === null ? {} : { authorization: `Bearer ${token}` };
  const length: Record<string, string> = contentLength === null ? {} : { 'content-length': contentLength };
  return testWorker.fetch(mediaUrl({ sha256 }), {
    method: 'PUT',
    headers: { ...authorization, ...length, 'content-type': mime },
    body: bytes,
  });
}

function get({ token, sha256 }: { token: string | null; sha256: string }): Promise<Response> {
  const authorization: Record<string, string> = token === null ? {} : { authorization: `Bearer ${token}` };
  return testWorker.fetch(mediaUrl({ sha256 }), { headers: authorization });
}

describe('media in R2', () => {
  it('stores the bytes under the key of the owner, registers mime and size, and serves them back to the owner', async () => {
    const token = await tokenOf({ owner: primaryOwner() });
    const sha256 = shaOf({ bytes: BYTES });
    const stored = await put({ token, sha256, bytes: BYTES });
    expect(stored.status).toBe(STATUS.ok);
    expect(await stored.json()).toEqual({ sha256, size: BYTES.length });
    expect(await testEnvironment.MEDIA.head(mediaKeyOf({ ownerId: primaryOwner().ownerId, sha256 }))).not.toBeNull();
    expect(await withBrainPorts({ owner: primaryOwner(), work: ({ media }) => media.mediaRows() })).toEqual([
      { sha256, mime: PNG, size: BYTES.length },
    ]);
    const served = await get({ token, sha256 });
    expect(served.status).toBe(STATUS.ok);
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(BYTES);
    expect(served.headers.get('content-type')).toBe(PNG);
    expect(served.headers.get('content-disposition')).toBe('attachment');
    expect(served.headers.get('x-content-type-options')).toBe('nosniff');
    expect(served.headers.get('content-security-policy')).toContain('sandbox');
    expect(served.headers.get('cache-control')).toBe('no-store');
  });

  it('refuses bytes that do not match the sha256 in the path and stores nothing', async () => {
    const token = await tokenOf({ owner: primaryOwner() });
    const wrong = shaOf({ bytes: new TextEncoder().encode('other bytes') });
    const refused = await put({ token, sha256: wrong, bytes: BYTES });
    expect(refused.status).toBe(STATUS.mismatch);
    expect(await testEnvironment.MEDIA.head(mediaKeyOf({ ownerId: primaryOwner().ownerId, sha256: wrong }))).toBeNull();
    expect(await withBrainPorts({ owner: primaryOwner(), work: ({ tables }) => tables.countRows({ table: BrainTable.Media }) })).toBe(0);
    expect((await get({ token, sha256: wrong })).status).toBe(STATUS.notFound);
  });

  it('answers 503 when the object store fails on write, not a digest mismatch', async () => {
    const token = await tokenOf({ owner: primaryOwner() });
    const sha256 = shaOf({ bytes: BYTES });
    const failingPut = vi.spyOn(testEnvironment.MEDIA, 'put').mockRejectedValueOnce(new Error('put: connection reset'));
    const failed = await put({ token, sha256, bytes: BYTES });
    failingPut.mockRestore();
    expect(failed.status).toBe(STATUS.unavailable);
    expect(await testEnvironment.MEDIA.head(mediaKeyOf({ ownerId: primaryOwner().ownerId, sha256 }))).toBeNull();
  });

  it('refuses a body that is not as long as it declares', async () => {
    const sized = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(BYTES);
        controller.close();
      },
    }).pipeThrough(new FixedLengthStream(BYTES.length + 5));
    await expect(new Response(sized).arrayBuffer()).rejects.toThrow();
  });

  it('caps the declared size and requires a length and a media type', async () => {
    const token = await tokenOf({ owner: primaryOwner() });
    const sha256 = shaOf({ bytes: BYTES });
    expect((await put({ token, sha256, bytes: BYTES, contentLength: String(MEDIA_MAX_BYTES + 1) })).status).toBe(STATUS.tooLarge);
    expect((await put({ token, sha256, bytes: BYTES, contentLength: 'abc' })).status).toBe(STATUS.badRequest);
    expect((await put({ token, sha256, bytes: BYTES, mime: 'not a media type' })).status).toBe(STATUS.badRequest);
    const streamed = await testWorker.fetch(mediaUrl({ sha256 }), {
      method: 'PUT',
      headers: { authorization: `Bearer ${token}`, 'content-type': PNG },
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(BYTES);
          controller.close();
        },
      }),
      duplex: 'half',
    } as RequestInit);
    expect(streamed.status).toBe(STATUS.lengthRequired);
    expect(await testEnvironment.MEDIA.head(mediaKeyOf({ ownerId: primaryOwner().ownerId, sha256 }))).toBeNull();
  });

  it('answers not found to a path that is not a sha256', async () => {
    const token = await tokenOf({ owner: primaryOwner() });
    expect(
      (await testWorker.fetch(`${ORIGIN_ADDRESS}${MEDIA_ROUTE}/not-a-hash`, { headers: { authorization: `Bearer ${token}` } })).status,
    ).toBe(STATUS.notFound);
  });

  it('refuses a request without a token and every role that is not the owner', async () => {
    const sha256 = shaOf({ bytes: BYTES });
    expect((await put({ token: null, sha256, bytes: BYTES })).status).toBe(STATUS.unauthorized);
    expect((await get({ token: null, sha256 })).status).toBe(STATUS.unauthorized);
    await put({ token: await tokenOf({ owner: primaryOwner() }), sha256, bytes: BYTES });
    const others = Object.values(AgentRole).filter((role) => role !== AgentRole.Owner);
    for (const role of others) {
      const token = await tokenOf({ owner: primaryOwner(), role });
      expect((await put({ token, sha256, bytes: BYTES })).status).toBe(STATUS.forbidden);
      expect((await get({ token, sha256 })).status).toBe(STATUS.forbidden);
    }
  });

  it("never serves another owner's media, even by its exact sha256", async () => {
    const sha256 = shaOf({ bytes: BYTES });
    const first = primaryOwner();
    await put({ token: await tokenOf({ owner: first }), sha256, bytes: BYTES });
    const second = await createOwner();
    const secondToken = await tokenOf({ owner: second });
    expect((await get({ token: secondToken, sha256 })).status).toBe(STATUS.notFound);
    expect(await testEnvironment.MEDIA.head(mediaKeyOf({ ownerId: second.ownerId, sha256 }))).toBeNull();
    await put({ token: secondToken, sha256, bytes: BYTES });
    expect(mediaKeyOf({ ownerId: first.ownerId, sha256 })).not.toBe(mediaKeyOf({ ownerId: second.ownerId, sha256 }));
    expect((await get({ token: await tokenOf({ owner: first }), sha256 })).status).toBe(STATUS.ok);
  });

  it('links a source to uploaded media by sha256 and exports the pointers', async () => {
    const owner = primaryOwner();
    const token = await tokenOf({ owner });
    const sha256 = shaOf({ bytes: BYTES });
    await put({ token, sha256, bytes: BYTES });
    const response = await callTool({
      token,
      name: Tool.ImportSources,
      args: {
        items: [
          {
            externalReference: 'drive:whiteboard',
            originalDate: '2021-05-06',
            box: 'work-personal',
            sourceType: MediaType.ChatScreenshot,
            title: 'Whiteboard',
            text: 'Roadmap sketch captured from the whiteboard',
            model: 'importer-test',
            media: [sha256],
          },
        ],
      },
    });
    expect(toolError(response)).toBeNull();
    expect((toolContent(response) as { counts: { created: number } }).counts.created).toBe(1);
    const [link] = await withBrainPorts({ owner, work: ({ media }) => media.sourceMediaRows() });
    expect(link).toMatchObject({ sha256 });
    const exported = toolContent(await callTool({ token, name: Tool.ExportRecords, args: { limit: 200 } })) as Exported;
    expect(exported.records.filter((record) => record.record === ExportRecordKind.SourceMedia)).toEqual([
      { record: ExportRecordKind.SourceMedia, sourceId: link?.sourceId, sha256, mime: PNG, size: BYTES.length },
    ]);
    const source = exported.records.find((record) => record.record === ExportRecordKind.Source && record.id === link?.sourceId);
    expect(source).toMatchObject({ externalReference: 'drive:whiteboard', originalDate: '2021-05-06', supersededBy: null });
  });

  it('links the same media once when an item names it twice', async () => {
    const owner = primaryOwner();
    const token = await tokenOf({ owner });
    const sha256 = shaOf({ bytes: BYTES });
    await put({ token, sha256, bytes: BYTES });
    const response = await callTool({
      token,
      name: Tool.ImportSources,
      args: {
        items: [
          {
            externalReference: 'drive:twice',
            originalDate: '2021-05-06',
            box: 'work-personal',
            sourceType: MediaType.ChatScreenshot,
            title: 'Twice',
            text: 'The same capture attached two times',
            model: 'importer-test',
            media: [sha256, sha256],
          },
        ],
      },
    });
    expect(toolError(response)).toBeNull();
    expect((toolContent(response) as { counts: { created: number } }).counts.created).toBe(1);
    expect((await withBrainPorts({ owner, work: ({ media }) => media.sourceMediaRows() })).map((row) => ({ sha256: row.sha256 }))).toEqual([
      { sha256 },
    ]);
  });
});
