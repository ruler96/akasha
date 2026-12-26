import { createHash } from 'node:crypto';
import { testEnvironment, testWorker } from './adapters/test-worker';
import {
  AgentRole,
  HTTP_BAD_REQUEST_STATUS_CODE,
  HTTP_FORBIDDEN_STATUS_CODE,
  HTTP_NOT_FOUND_STATUS_CODE,
  HTTP_OK_STATUS_CODE,
  HTTP_PAYLOAD_TOO_LARGE_STATUS_CODE,
  HTTP_SERVICE_UNAVAILABLE_STATUS_CODE,
  HTTP_UNPROCESSABLE_STATUS_CODE,
  MEDIA_MULTIPART_MAX_PARTS,
  MEDIA_PART_MAX_BYTES,
  Tool,
} from '@akasha/core';
import { describe, expect, it, vi } from 'vitest';
import { MEDIA_ROUTE, OWNER_SELECTION_LIMITED_MESSAGE } from '../src/constants';
import { mediaKeyOf, stagingKeyOf } from '../src/media-key';
import { withBrainPorts } from './adapters/brain';
import { callTool, obtainToken, ORIGIN_ADDRESS, toolError } from './client';
import { createOwner, primaryOwner, type TestOwner } from './owners';

type Part = { partNumber: number; etag: string };

const MINIMUM_PART_BYTES = 5 * 1024 * 1024;
const TAIL_BYTES = 1234;
const VIDEO = 'video/mp4';
const STATUS = {
  ok: HTTP_OK_STATUS_CODE,
  badRequest: HTTP_BAD_REQUEST_STATUS_CODE,
  forbidden: HTTP_FORBIDDEN_STATUS_CODE,
  notFound: HTTP_NOT_FOUND_STATUS_CODE,
  tooLarge: HTTP_PAYLOAD_TOO_LARGE_STATUS_CODE,
  mismatch: HTTP_UNPROCESSABLE_STATUS_CODE,
  unavailable: HTTP_SERVICE_UNAVAILABLE_STATUS_CODE,
};

function bytesOf({ length, seed }: { length: number; seed: number }): Uint8Array<ArrayBuffer> {
  return new Uint8Array(length).map((_, index) => (index * 31 + seed) % 251);
}

const FIRST_PART = bytesOf({ length: MINIMUM_PART_BYTES, seed: 1 });
const LAST_PART = bytesOf({ length: TAIL_BYTES, seed: 2 });
const SHA256 = createHash('sha256').update(FIRST_PART).update(LAST_PART).digest('hex');
const WRONG_SHA256 = createHash('sha256').update('another video').digest('hex');

async function tokenOf({ owner = primaryOwner(), role = AgentRole.Owner }: { owner?: TestOwner; role?: AgentRole }): Promise<string> {
  return (await obtainToken({ owner, role })).access_token;
}

function route({ sha256, path = '' }: { sha256: string; path?: string }): string {
  return `${ORIGIN_ADDRESS}${MEDIA_ROUTE}/${sha256}/uploads${path}`;
}

function authorized({ token }: { token: string }): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

function create({ token, sha256 = SHA256, mime = VIDEO }: { token: string; sha256?: string; mime?: string }): Promise<Response> {
  return testWorker.fetch(route({ sha256 }), { method: 'POST', headers: { ...authorized({ token }), 'content-type': mime } });
}

async function createdUploadId({ token, sha256 = SHA256 }: { token: string; sha256?: string }): Promise<string> {
  const response = await create({ token, sha256 });
  expect(response.status).toBe(STATUS.ok);
  return ((await response.json()) as { uploadId: string }).uploadId;
}

function putPart({
  token,
  uploadId,
  partNumber,
  bytes,
  sha256 = SHA256,
}: {
  token: string;
  uploadId: string;
  partNumber: number;
  bytes: Uint8Array<ArrayBuffer>;
  sha256?: string;
}): Promise<Response> {
  const path = `/${encodeURIComponent(uploadId)}/${partNumber}`;
  return testWorker.fetch(route({ sha256, path }), {
    method: 'PUT',
    headers: { ...authorized({ token }), 'content-length': String(bytes.length) },
    body: bytes,
  });
}

async function uploadedPart({
  token,
  uploadId,
  partNumber,
  bytes,
  sha256,
}: {
  token: string;
  uploadId: string;
  partNumber: number;
  bytes: Uint8Array<ArrayBuffer>;
  sha256: string;
}): Promise<Part> {
  const response = await putPart({ token, uploadId, partNumber, bytes, sha256 });
  expect(response.status).toBe(STATUS.ok);
  return (await response.json()) as Part;
}

function complete({
  token,
  uploadId,
  parts,
  sha256 = SHA256,
}: {
  token: string;
  uploadId: string;
  parts: Part[];
  sha256?: string;
}): Promise<Response> {
  return testWorker.fetch(route({ sha256, path: `/${encodeURIComponent(uploadId)}/complete` }), {
    method: 'POST',
    headers: { ...authorized({ token }), 'content-type': 'application/json' },
    body: JSON.stringify({ parts }),
  });
}

async function uploadBothParts({
  token,
  uploadId,
  sha256 = SHA256,
}: {
  token: string;
  uploadId: string;
  sha256?: string;
}): Promise<Part[]> {
  return [
    await uploadedPart({ token, uploadId, partNumber: 1, bytes: FIRST_PART, sha256 }),
    await uploadedPart({ token, uploadId, partNumber: 2, bytes: LAST_PART, sha256 }),
  ];
}

describe('multipart media upload', () => {
  it('stores a video sent in parts, checks its sha256 and registers it', async () => {
    const token = await tokenOf({});
    const uploadId = await createdUploadId({ token });
    const parts = await uploadBothParts({ token, uploadId });
    const completed = await complete({ token, uploadId, parts });
    expect(completed.status).toBe(STATUS.ok);
    expect(await completed.json()).toEqual({ sha256: SHA256, size: FIRST_PART.length + LAST_PART.length });
    expect(await withBrainPorts({ owner: primaryOwner(), work: ({ sourceInspection }) => sourceInspection.mediaRows() })).toEqual([
      { sha256: SHA256, mime: VIDEO, size: FIRST_PART.length + LAST_PART.length },
    ]);
    const served = await testWorker.fetch(`${ORIGIN_ADDRESS}${MEDIA_ROUTE}/${SHA256}`, { headers: authorized({ token }) });
    expect(
      createHash('sha256')
        .update(new Uint8Array(await served.arrayBuffer()))
        .digest('hex'),
    ).toBe(SHA256);
  });

  it('deletes the object and registers nothing when the bytes do not match the sha256', async () => {
    const token = await tokenOf({});
    const uploadId = await createdUploadId({ token, sha256: WRONG_SHA256 });
    const parts = await uploadBothParts({ token, uploadId, sha256: WRONG_SHA256 });
    const completed = await complete({ token, uploadId, parts, sha256: WRONG_SHA256 });
    expect(completed.status).toBe(STATUS.mismatch);
    expect(await testEnvironment.MEDIA.head(mediaKeyOf({ ownerId: primaryOwner().ownerId, sha256: WRONG_SHA256 }))).toBeNull();
    expect(await withBrainPorts({ owner: primaryOwner(), work: ({ sourceInspection }) => sourceInspection.mediaCounts() })).toEqual([
      { total: 0 },
    ]);
  });

  it('answers 503 and registers nothing when the verified copy cannot be written', async () => {
    const token = await tokenOf({});
    const uploadId = await createdUploadId({ token });
    const parts = await uploadBothParts({ token, uploadId });
    const failingPut = vi.spyOn(testEnvironment.MEDIA, 'put').mockRejectedValueOnce(new Error('put: connection reset'));
    const completed = await complete({ token, uploadId, parts });
    failingPut.mockRestore();
    expect(completed.status).toBe(STATUS.unavailable);
    expect(await withBrainPorts({ owner: primaryOwner(), work: ({ sourceInspection }) => sourceInspection.mediaCounts() })).toEqual([
      { total: 0 },
    ]);
  });

  it('keeps a stored object under the same sha256 when a multipart upload with other bytes fails, and leaves no staging object', async () => {
    const token = await tokenOf({});
    const { ownerId } = primaryOwner();
    const original = 'verified bytes';
    await testEnvironment.MEDIA.put(mediaKeyOf({ ownerId, sha256: WRONG_SHA256 }), original, { httpMetadata: { contentType: VIDEO } });
    const uploadId = await createdUploadId({ token, sha256: WRONG_SHA256 });
    const parts = await uploadBothParts({ token, uploadId, sha256: WRONG_SHA256 });
    expect((await complete({ token, uploadId, parts, sha256: WRONG_SHA256 })).status).toBe(STATUS.mismatch);
    expect(await (await testEnvironment.MEDIA.get(mediaKeyOf({ ownerId, sha256: WRONG_SHA256 })))?.text()).toBe(original);
    expect(await testEnvironment.MEDIA.head(stagingKeyOf({ ownerId, sha256: WRONG_SHA256 }))).toBeNull();
  });

  it('reads the staging object once and lets the storage check the sha256 on write', async () => {
    const token = await tokenOf({});
    const { ownerId } = primaryOwner();
    const uploadId = await createdUploadId({ token });
    const parts = await uploadBothParts({ token, uploadId });
    const reads = vi.spyOn(testEnvironment.MEDIA, 'get');
    const completed = await complete({ token, uploadId, parts });
    const stagingReads = reads.mock.calls.filter(([key]) => key === stagingKeyOf({ ownerId, sha256: SHA256 }));
    reads.mockRestore();
    expect(completed.status).toBe(STATUS.ok);
    expect(stagingReads).toHaveLength(1);
    expect(await testEnvironment.MEDIA.head(stagingKeyOf({ ownerId, sha256: SHA256 }))).toBeNull();
  });

  it('refuses every role that is not the owner and an owner limited to some boxes', async () => {
    const others = Object.values(AgentRole).filter((role) => role !== AgentRole.Owner);
    for (const role of others) expect((await create({ token: await tokenOf({ role }) })).status).toBe(STATUS.forbidden);
    const limited = await tokenOf({});
    expect(
      toolError(await callTool({ token: limited, name: Tool.SetConnectionBoxes, args: { mode: 'selected', boxes: ['work-personal'] } })),
    ).toBeNull();
    const refused = await create({ token: limited });
    expect(refused.status).toBe(STATUS.forbidden);
    expect(await refused.text()).toBe(OWNER_SELECTION_LIMITED_MESSAGE);
  });

  it('bounds the part size, the part number and the media type', async () => {
    const token = await tokenOf({});
    const uploadId = await createdUploadId({ token });
    const oversized = await putPart({ token, uploadId, partNumber: 1, bytes: new Uint8Array(MEDIA_PART_MAX_BYTES + 1) });
    expect(oversized.status).toBe(STATUS.tooLarge);
    expect((await putPart({ token, uploadId, partNumber: 0, bytes: LAST_PART })).status).toBe(STATUS.notFound);
    expect((await putPart({ token, uploadId, partNumber: MEDIA_MULTIPART_MAX_PARTS + 1, bytes: LAST_PART })).status).toBe(
      STATUS.badRequest,
    );
    expect((await create({ token, mime: 'not a media type' })).status).toBe(STATUS.badRequest);
  });

  it.each([
    { step: 'a part', method: 'PUT', path: '/upload-1/1', body: FIRST_PART },
    { step: 'complete', method: 'POST', path: '/upload-1/complete', body: JSON.stringify({ parts: [{ partNumber: 1, etag: 'etag-1' }] }) },
    { step: 'abort', method: 'DELETE', path: '/upload-1', body: undefined },
  ])('answers 503, not 404, when the storage fails on $step', async ({ method, path, body }) => {
    const token = await tokenOf({});
    const failure = () => Promise.reject(new Error('We encountered an internal error. Please try again. (10001)'));
    const resume = vi
      .spyOn(testEnvironment.MEDIA, 'resumeMultipartUpload')
      .mockReturnValue({ uploadId: 'upload-1', key: 'key', uploadPart: failure, complete: failure, abort: failure });
    const response = await testWorker.fetch(route({ sha256: SHA256, path }), {
      method,
      headers: {
        ...authorized({ token }),
        ...(method === 'PUT' ? { 'content-length': String(FIRST_PART.length) } : {}),
        ...(method === 'POST' ? { 'content-type': 'application/json' } : {}),
      },
      body,
    });
    resume.mockRestore();
    expect(response.status).toBe(STATUS.unavailable);
  });

  it('answers 404 when the storage reports the upload does not exist', async () => {
    const token = await tokenOf({});
    const failure = () => Promise.reject(new Error('uploadPart: The specified multipart upload does not exist. (10024)'));
    const resume = vi
      .spyOn(testEnvironment.MEDIA, 'resumeMultipartUpload')
      .mockReturnValue({ uploadId: 'upload-1', key: 'key', uploadPart: failure, complete: failure, abort: failure });
    const response = await testWorker.fetch(route({ sha256: SHA256, path: '/upload-1' }), {
      method: 'DELETE',
      headers: authorized({ token }),
    });
    resume.mockRestore();
    expect(response.status).toBe(STATUS.notFound);
  });

  it('keeps an upload to its owner and ends it on abort', async () => {
    const token = await tokenOf({});
    const uploadId = await createdUploadId({ token });
    const stranger = await tokenOf({ owner: await createOwner() });
    expect((await putPart({ token: stranger, uploadId, partNumber: 1, bytes: FIRST_PART })).status).toBe(STATUS.notFound);
    const aborted = await testWorker.fetch(route({ sha256: SHA256, path: `/${encodeURIComponent(uploadId)}` }), {
      method: 'DELETE',
      headers: authorized({ token }),
    });
    expect(aborted.status).toBe(STATUS.ok);
    expect((await putPart({ token, uploadId, partNumber: 1, bytes: FIRST_PART })).status).toBe(STATUS.notFound);
    expect((await complete({ token, uploadId, parts: [{ partNumber: 1, etag: 'unknown' }] })).status).toBe(STATUS.notFound);
  });
});
