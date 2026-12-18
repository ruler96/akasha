import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MediaPreparer, PreparationInput } from '@akasha/media-preparer';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HttpStatus, PreparationStatus, RENDITIONS_DIRECTORY_NAME, START_BODY_MAX_BYTES } from './constants';
import { createMediaService } from './media-service';

const ORIGINAL = 'original-bytes';
const FIRST_PART = 'original-';
const SECOND_PART = 'bytes';
const RENDITION_NAME = 'speech-001.mp3';
const RENDITION_CONTENT = 'mp3-bytes';
const RENDITION_MIME = 'audio/mpeg';
const ORIGINAL_MIME = 'video/mp4';
const FAILURE_REASON = 'ffmpeg exited with status 1';

type StatusBody = { status: PreparationStatus; reason: string | null; renditions: { name: string; mime: string; size: number }[] };

type Gate = { release: () => void; fail: (reason: string) => void; promise: Promise<void> };

function createGate(): Gate {
  let release = () => {};
  let fail = (_reason: string) => {};
  const promise = new Promise<void>((resolve, reject) => {
    release = resolve;
    fail = (reason) => reject(new Error(reason));
  });
  promise.catch(() => {});
  return { release, fail, promise };
}

describe('media service', () => {
  let workDirectory: string;
  let server: Server;
  let baseUrl: string;
  let gate: Gate;
  let preparedInputs: PreparationInput[];

  const preparer: MediaPreparer = async (input) => {
    preparedInputs.push(input);
    await gate.promise;
    const path = join(input.directory, RENDITION_NAME);
    await writeFile(path, RENDITION_CONTENT);
    return [{ path, mime: RENDITION_MIME }];
  };

  const put = ({ offset, body }: { offset: number; body: string }) =>
    fetch(`${baseUrl}/input?offset=${offset}&mime=${ORIGINAL_MIME}`, { method: 'PUT', body });
  const start = ({ size }: { size: number }) =>
    fetch(`${baseUrl}/start`, {
      method: 'POST',
      body: JSON.stringify({ mime: ORIGINAL_MIME, size }),
      headers: { 'content-type': 'application/json' },
    });
  const status = async () => (await (await fetch(`${baseUrl}/status`)).json()) as StatusBody;
  const waitFor = async (expected: PreparationStatus) => {
    await expect.poll(async () => (await status()).status).toBe(expected);
  };

  beforeEach(async () => {
    workDirectory = join(await mkdtemp(join(tmpdir(), 'media-service-')), 'work');
    gate = createGate();
    preparedInputs = [];
    server = createServer(createMediaService({ preparer, workDirectory }));
    await new Promise<void>((resolve) => server.listen(0, resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    server.close();
    await rm(join(workDirectory, '..'), { recursive: true, force: true });
  });

  it('is idle before any input', async () => {
    expect(await status()).toEqual({ status: PreparationStatus.Idle, reason: null, renditions: [] });
  });

  it('appends parts in order and reports the received bytes', async () => {
    const first = await put({ offset: 0, body: FIRST_PART });
    const second = await put({ offset: FIRST_PART.length, body: SECOND_PART });
    expect(await first.json()).toEqual({ receivedBytes: FIRST_PART.length });
    expect(await second.json()).toEqual({ receivedBytes: ORIGINAL.length });
    expect(await readFile(join(workDirectory, 'input'), 'utf8')).toBe(ORIGINAL);
  });

  it('rejects a part whose offset differs from the received bytes', async () => {
    await put({ offset: 0, body: FIRST_PART });
    const response = await put({ offset: 0, body: FIRST_PART });
    expect(response.status).toBe(HttpStatus.Conflict);
    expect(await response.json()).toEqual({ receivedBytes: FIRST_PART.length });
    expect(await readFile(join(workDirectory, 'input'), 'utf8')).toBe(FIRST_PART);
  });

  it('refuses to start before the upload is complete', async () => {
    await put({ offset: 0, body: FIRST_PART });
    const response = await start({ size: ORIGINAL.length });
    expect(response.status).toBe(HttpStatus.Conflict);
    expect((await status()).status).toBe(PreparationStatus.Idle);
    expect(preparedInputs).toEqual([]);
  });

  it('refuses a second start while running', async () => {
    await put({ offset: 0, body: ORIGINAL });
    const first = await start({ size: ORIGINAL.length });
    const second = await start({ size: ORIGINAL.length });
    expect(first.status).toBe(HttpStatus.Accepted);
    expect(await first.json()).toEqual({ status: PreparationStatus.Running });
    expect(second.status).toBe(HttpStatus.Conflict);
    gate.release();
    await waitFor(PreparationStatus.Done);
    expect(preparedInputs).toHaveLength(1);
  });

  it('refuses more input once the preparation started', async () => {
    await put({ offset: 0, body: ORIGINAL });
    await start({ size: ORIGINAL.length });
    const response = await put({ offset: ORIGINAL.length, body: SECOND_PART });
    expect(response.status).toBe(HttpStatus.Conflict);
    gate.release();
  });

  it('passes the original and its mime to the preparer and goes from running to done', async () => {
    await put({ offset: 0, body: ORIGINAL });
    await start({ size: ORIGINAL.length });
    expect((await status()).status).toBe(PreparationStatus.Running);
    gate.release();
    await waitFor(PreparationStatus.Done);
    expect(preparedInputs[0]).toMatchObject({ mime: ORIGINAL_MIME, size: ORIGINAL.length, inputPath: join(workDirectory, 'input') });
    expect(await status()).toEqual({
      status: PreparationStatus.Done,
      reason: null,
      renditions: [{ name: RENDITION_NAME, mime: RENDITION_MIME, size: RENDITION_CONTENT.length }],
    });
  });

  it('reports the reason when the preparer fails', async () => {
    await put({ offset: 0, body: ORIGINAL });
    await start({ size: ORIGINAL.length });
    gate.fail(FAILURE_REASON);
    await waitFor(PreparationStatus.Failed);
    expect(await status()).toEqual({ status: PreparationStatus.Failed, reason: FAILURE_REASON, renditions: [] });
  });

  it('streams a rendition with its mime and answers 404 for an unknown one', async () => {
    await put({ offset: 0, body: ORIGINAL });
    await start({ size: ORIGINAL.length });
    gate.release();
    await waitFor(PreparationStatus.Done);
    const response = await fetch(`${baseUrl}/renditions/${RENDITION_NAME}`);
    expect(response.headers.get('content-type')).toBe(RENDITION_MIME);
    expect(await response.text()).toBe(RENDITION_CONTENT);
    expect((await fetch(`${baseUrl}/renditions/missing.mp3`)).status).toBe(HttpStatus.NotFound);
    expect((await fetch(`${baseUrl}/renditions/..%2Finput`)).status).toBe(HttpStatus.NotFound);
  });

  it('refuses a start body over the bounded size and starts nothing', async () => {
    const padding = 'x'.repeat(START_BODY_MAX_BYTES);
    const response = await fetch(`${baseUrl}/start`, {
      method: 'POST',
      body: JSON.stringify({ mime: ORIGINAL_MIME, size: 0, padding }),
      headers: { 'content-type': 'application/json' },
    });
    expect(response.status).toBe(HttpStatus.BadRequest);
    expect((await status()).status).toBe(PreparationStatus.Idle);
  });

  it('keeps serving when a rendition file disappears after it was announced', async () => {
    await put({ offset: 0, body: ORIGINAL });
    await start({ size: ORIGINAL.length });
    gate.release();
    await waitFor(PreparationStatus.Done);
    await rm(join(workDirectory, RENDITIONS_DIRECTORY_NAME, RENDITION_NAME));
    const response = await fetch(`${baseUrl}/renditions/${RENDITION_NAME}`).catch(() => null);
    expect(response === null || !response.ok || (await response.text().catch(() => '')) !== RENDITION_CONTENT).toBe(true);
    expect((await status()).status).toBe(PreparationStatus.Done);
  });

  it('wipes the work directory and goes back to idle on delete', async () => {
    await put({ offset: 0, body: ORIGINAL });
    await start({ size: ORIGINAL.length });
    gate.release();
    await waitFor(PreparationStatus.Done);
    const response = await fetch(`${baseUrl}/`, { method: 'DELETE' });
    expect(response.status).toBe(HttpStatus.Ok);
    expect(await readdir(workDirectory)).toEqual([]);
    expect(await status()).toEqual({ status: PreparationStatus.Idle, reason: null, renditions: [] });
    expect((await put({ offset: 0, body: FIRST_PART })).status).toBe(HttpStatus.Ok);
  });

  it('ignores a preparation that finishes after a delete', async () => {
    await put({ offset: 0, body: ORIGINAL });
    await start({ size: ORIGINAL.length });
    await fetch(`${baseUrl}/`, { method: 'DELETE' });
    gate.fail(FAILURE_REASON);
    await expect.poll(async () => preparedInputs.length).toBe(1);
    expect(await status()).toEqual({ status: PreparationStatus.Idle, reason: null, renditions: [] });
  });
});
