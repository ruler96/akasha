import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MediaPreparation, MediaTiler, PreparationInput } from '@akasha/media-preparer';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HttpStatus, PreparationStatus, RENDITIONS_DIRECTORY_NAME, START_BODY_MAX_BYTES, TILES_MAX_BAND_COUNT } from '../constants';
import type { MediaServer } from '../media-server-port';
import { createPreparationMachine } from '../preparation-machine';
import { mediaServerOf } from './media-service';

const LOOPBACK_HOST = '127.0.0.1';
const EPHEMERAL_PORT = 0;
const ADDRESS_IN_USE_CODE = 'EADDRINUSE';

async function startedOf({ mediaServer }: { mediaServer: MediaServer }): Promise<string> {
  const port = await mediaServer.listen({ host: LOOPBACK_HOST, port: EPHEMERAL_PORT });
  return `http://${LOOPBACK_HOST}:${port}`;
}
const ORIGINAL = 'original-bytes';
const FIRST_PART = 'original-';
const SECOND_PART = 'bytes';
const TEXT_LAYER_MIME = 'text/plain';
const RENDITION_NAME = 'speech-001.mp3';
const RENDITION_CONTENT = 'mp3-bytes';
const RENDITION_MIME = 'audio/mpeg';
const ORIGINAL_MIME = 'video/mp4';
const FAILURE_REASON = 'ffmpeg exited with status 1';
const BAND_NAME = 'band-1.png';
const BAND_CONTENT = 'band-bytes';
const BAND_MIME = 'image/png';
const BAND_COUNT = 3;
const TILING_FAILURE_REASON = 'magick failed on media original: crop refused';

type PageBatch = { nextPage: number | null; pageTotal: number };

type StatusBody = {
  status: PreparationStatus;
  reason: string | null;
  note: string | null;
  pageBatch: PageBatch | null;
  renditions: { name: string; mime: string; size: number }[];
};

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

function untilReleasedOrStopped({ released, signal }: { released: Promise<void>; signal: AbortSignal | undefined }): Promise<void> {
  if (signal === undefined) return released;
  const stopped = new Promise<void>((resolve) => {
    if (signal.aborted) resolve();
    signal.addEventListener('abort', () => resolve(), { once: true });
  });
  return Promise.race([released, stopped]);
}

describe('media service', () => {
  let workDirectory: string;
  let server: MediaServer;
  let baseUrl: string;
  let gate: Gate;
  let preparedInputs: PreparationInput[];
  let tilingFailure: string | null;
  let preparedNote: string | null;
  let producesTextLayer: boolean;
  let preparedBatch: PageBatch | null;

  const preparer: MediaPreparation = async (input) => {
    preparedInputs.push(input);
    await untilReleasedOrStopped({ released: gate.promise, signal: input.signal });
    const path = join(input.directory, RENDITION_NAME);
    await writeFile(path, RENDITION_CONTENT);
    return {
      renditions: [{ path, mime: producesTextLayer ? TEXT_LAYER_MIME : RENDITION_MIME }],
      note: preparedNote,
      pageBatch: preparedBatch,
    };
  };

  const tiler: MediaTiler = async (input) => {
    if (tilingFailure !== null) throw new Error(tilingFailure);
    const path = join(input.directory, BAND_NAME);
    await writeFile(path, BAND_CONTENT);
    return [{ path, mime: BAND_MIME }];
  };

  const put = ({ offset, body }: { offset: number; body: string }) =>
    fetch(`${baseUrl}/input?offset=${offset}&mime=${ORIGINAL_MIME}`, { method: 'PUT', body });
  const start = ({ size, extractText = false, fromPage = 1 }: { size: number; extractText?: boolean; fromPage?: number }) =>
    fetch(`${baseUrl}/start`, {
      method: 'POST',
      body: JSON.stringify({ mime: ORIGINAL_MIME, size, extractText, fromPage }),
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
    tilingFailure = null;
    preparedNote = null;
    producesTextLayer = false;
    preparedBatch = null;
    server = mediaServerOf({ preparer, tiler, workDirectory, machine: createPreparationMachine() });
    baseUrl = await startedOf({ mediaServer: server });
  });

  afterEach(async () => {
    await server.close();
    await rm(join(workDirectory, '..'), { recursive: true, force: true });
  });

  it('is idle before any input', async () => {
    expect(await status()).toEqual({ status: PreparationStatus.Idle, reason: null, note: null, pageBatch: null, renditions: [] });
  });

  it('listens on an ephemeral port and returns the port it bound', async () => {
    const ephemeral = mediaServerOf({ preparer, tiler, workDirectory, machine: createPreparationMachine() });
    const port = await ephemeral.listen({ host: LOOPBACK_HOST, port: EPHEMERAL_PORT });
    await ephemeral.close();
    expect(port).toBeGreaterThan(0);
  });

  it('binds the loopback host it is given, so no other listener on that port can answer for it', async () => {
    const bound = mediaServerOf({ preparer, tiler, workDirectory, machine: createPreparationMachine() });
    const port = await bound.listen({ host: LOOPBACK_HOST, port: EPHEMERAL_PORT });
    const intruder = createServer();
    const clash = await new Promise<NodeJS.ErrnoException | null>((resolve) => {
      intruder.once('error', (error: NodeJS.ErrnoException) => resolve(error));
      intruder.listen(port, LOOPBACK_HOST, () => resolve(null));
    });
    intruder.close();
    await bound.close();
    expect(clash?.code).toBe(ADDRESS_IN_USE_CODE);
  });

  it('rejects listen when the port is already taken', async () => {
    const occupier = createServer();
    await new Promise<void>((resolve) => occupier.listen(0, LOOPBACK_HOST, resolve));
    const taken = (occupier.address() as AddressInfo).port;
    const clash = mediaServerOf({ preparer, tiler, workDirectory, machine: createPreparationMachine() });
    await expect(clash.listen({ host: LOOPBACK_HOST, port: taken })).rejects.toThrow();
    await new Promise<void>((resolve, reject) => occupier.close((error) => (error ? reject(error) : resolve())));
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

  it('refuses an upload past its byte cap with 413 and keeps the file within the cap', async () => {
    const capped = mediaServerOf({
      preparer,
      tiler,
      workDirectory,
      uploadMaxBytes: FIRST_PART.length,
      machine: createPreparationMachine(),
    });
    const cappedUrl = await startedOf({ mediaServer: capped });
    const response = await fetch(`${cappedUrl}/input?offset=0&mime=${ORIGINAL_MIME}`, { method: 'PUT', body: ORIGINAL });
    await capped.close();
    expect(response.status).toBe(HttpStatus.PayloadTooLarge);
    expect((await stat(join(workDirectory, 'input'))).size).toBeLessThanOrEqual(FIRST_PART.length);
  });

  it('hands the text-layer request to the preparer with the start', async () => {
    await put({ offset: 0, body: ORIGINAL });
    const response = await start({ size: ORIGINAL.length, extractText: true });
    expect(response.status).toBe(HttpStatus.Accepted);
    gate.release();
    await waitFor(PreparationStatus.Done);
    expect(preparedInputs.map(({ extractText }) => extractText)).toEqual([true]);
  });

  it('refuses a start that does not say whether to read the text layer', async () => {
    await put({ offset: 0, body: ORIGINAL });
    const response = await fetch(`${baseUrl}/start`, {
      method: 'POST',
      body: JSON.stringify({ mime: ORIGINAL_MIME, size: ORIGINAL.length }),
      headers: { 'content-type': 'application/json' },
    });
    expect(response.status).toBe(HttpStatus.BadRequest);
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
      note: null,

      pageBatch: null,
      renditions: [{ name: RENDITION_NAME, mime: RENDITION_MIME, size: RENDITION_CONTENT.length }],
    });
  });

  it('reports the note of a PDF longer than the pages it renders, once it is done', async () => {
    const note = 'rendered 100 of 150 pages';
    preparedNote = note;
    await put({ offset: 0, body: ORIGINAL });
    await start({ size: ORIGINAL.length });
    gate.release();
    await waitFor(PreparationStatus.Done);
    expect((await status()).note).toBe(note);
  });

  it('reports the next page of a text-layer PDF whose scanned pages are rendered in batches, once it is done', async () => {
    preparedBatch = { nextPage: 102, pageTotal: 105 };
    producesTextLayer = true;
    await put({ offset: 0, body: ORIGINAL });
    await start({ size: ORIGINAL.length, extractText: true });
    gate.release();
    await waitFor(PreparationStatus.Done);
    expect((await status()).pageBatch).toEqual({ nextPage: 102, pageTotal: 105 });
  });

  it('starts the next batch of a text-layer PDF from the page it is given, after the batch is done', async () => {
    preparedBatch = { nextPage: 102, pageTotal: 105 };
    producesTextLayer = true;
    await put({ offset: 0, body: ORIGINAL });
    await start({ size: ORIGINAL.length, extractText: true });
    gate.release();
    await waitFor(PreparationStatus.Done);
    preparedBatch = null;
    gate = createGate();
    await start({ size: ORIGINAL.length, extractText: true, fromPage: 102 });
    gate.release();
    await waitFor(PreparationStatus.Done);
    expect(preparedInputs.map(({ fromPage }) => fromPage)).toEqual([1, 102]);
  });

  it('refuses a duplicate start of a finished original, which renders nothing again', async () => {
    preparedBatch = null;
    await put({ offset: 0, body: ORIGINAL });
    await start({ size: ORIGINAL.length });
    gate.release();
    await waitFor(PreparationStatus.Done);
    const duplicate = await start({ size: ORIGINAL.length });
    expect(duplicate.status).toBe(HttpStatus.Conflict);
    expect(preparedInputs).toHaveLength(1);
  });

  it('refuses a start of a finished batch that does not continue from its cursor', async () => {
    preparedBatch = { nextPage: 102, pageTotal: 105 };
    producesTextLayer = true;
    await put({ offset: 0, body: ORIGINAL });
    await start({ size: ORIGINAL.length, extractText: true });
    gate.release();
    await waitFor(PreparationStatus.Done);
    const wrongPage = await start({ size: ORIGINAL.length, extractText: true, fromPage: 1 });
    expect(wrongPage.status).toBe(HttpStatus.Conflict);
    expect(preparedInputs).toHaveLength(1);
  });

  it('reports the note of the scanned pages a text-layer PDF leaves out, once it is done', async () => {
    const note = 'rendered 100 of 105 pages without text';
    preparedNote = note;
    producesTextLayer = true;
    await put({ offset: 0, body: ORIGINAL });
    await start({ size: ORIGINAL.length, extractText: true });
    gate.release();
    await waitFor(PreparationStatus.Done);
    expect((await status()).note).toBe(note);
  });

  it('reports the reason when the preparer fails', async () => {
    await put({ offset: 0, body: ORIGINAL });
    await start({ size: ORIGINAL.length });
    gate.fail(FAILURE_REASON);
    await waitFor(PreparationStatus.Failed);
    expect(await status()).toEqual({
      status: PreparationStatus.Failed,
      reason: FAILURE_REASON,
      note: null,
      pageBatch: null,
      renditions: [],
    });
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

  it('serves on the loopback address the base URL names, so no other listener can answer for it', async () => {
    expect(new URL(baseUrl).hostname).toBe(LOOPBACK_HOST);
    expect((await fetch(`${baseUrl}/status`)).status).toBe(HttpStatus.Ok);
  });

  it('tiles the original into bands on demand and serves each band as a rendition', async () => {
    await put({ offset: 0, body: ORIGINAL });
    const response = await fetch(`${baseUrl}/tiles`, {
      method: 'POST',
      body: JSON.stringify({ mime: ORIGINAL_MIME, size: ORIGINAL.length, bandCount: BAND_COUNT }),
      headers: { 'content-type': 'application/json' },
    });
    expect(response.status).toBe(HttpStatus.Ok);
    expect(await response.json()).toEqual({ renditions: [{ name: BAND_NAME, mime: BAND_MIME, size: BAND_CONTENT.length }] });
    const band = await fetch(`${baseUrl}/renditions/${BAND_NAME}`);
    expect(await band.text()).toBe(BAND_CONTENT);
  });

  it('refuses a band count above the bound and tiles nothing', async () => {
    await put({ offset: 0, body: ORIGINAL });
    const response = await fetch(`${baseUrl}/tiles`, {
      method: 'POST',
      body: JSON.stringify({ mime: ORIGINAL_MIME, size: ORIGINAL.length, bandCount: TILES_MAX_BAND_COUNT + 1 }),
      headers: { 'content-type': 'application/json' },
    });
    expect(response.status).toBe(HttpStatus.BadRequest);
  });

  it('refuses to tile before the whole original is uploaded', async () => {
    await put({ offset: 0, body: FIRST_PART });
    const response = await fetch(`${baseUrl}/tiles`, {
      method: 'POST',
      body: JSON.stringify({ mime: ORIGINAL_MIME, size: ORIGINAL.length, bandCount: BAND_COUNT }),
      headers: { 'content-type': 'application/json' },
    });
    expect(response.status).toBe(HttpStatus.Conflict);
  });

  it('answers 422 with the reason when tiling fails, so the server does not retry it as transient', async () => {
    await put({ offset: 0, body: ORIGINAL });
    tilingFailure = TILING_FAILURE_REASON;
    const response = await fetch(`${baseUrl}/tiles`, {
      method: 'POST',
      body: JSON.stringify({ mime: ORIGINAL_MIME, size: ORIGINAL.length, bandCount: BAND_COUNT }),
      headers: { 'content-type': 'application/json' },
    });
    expect(response.status).toBe(HttpStatus.UnprocessableEntity);
    expect(await response.json()).toEqual({ reason: TILING_FAILURE_REASON });
  });

  it('wipes the work directory and goes back to idle on delete', async () => {
    await put({ offset: 0, body: ORIGINAL });
    await start({ size: ORIGINAL.length });
    gate.release();
    await waitFor(PreparationStatus.Done);
    const response = await fetch(`${baseUrl}/`, { method: 'DELETE' });
    expect(response.status).toBe(HttpStatus.Ok);
    expect(await readdir(workDirectory)).toEqual([]);
    expect(await status()).toEqual({ status: PreparationStatus.Idle, reason: null, note: null, pageBatch: null, renditions: [] });
    expect((await put({ offset: 0, body: FIRST_PART })).status).toBe(HttpStatus.Ok);
  });

  it('ignores a preparation that finishes after a delete', async () => {
    await put({ offset: 0, body: ORIGINAL });
    await start({ size: ORIGINAL.length });
    await fetch(`${baseUrl}/`, { method: 'DELETE' });
    gate.fail(FAILURE_REASON);
    await expect.poll(async () => preparedInputs.length).toBe(1);
    expect(await status()).toEqual({ status: PreparationStatus.Idle, reason: null, note: null, pageBatch: null, renditions: [] });
  });

  it('stops the running preparation when the work is deleted', async () => {
    await put({ offset: 0, body: ORIGINAL });
    await start({ size: ORIGINAL.length });
    await expect.poll(async () => preparedInputs.length).toBe(1);
    await fetch(`${baseUrl}/`, { method: 'DELETE' });
    expect(preparedInputs.at(0)?.signal?.aborted).toBe(true);
    gate.release();
  });

  it('cuts the file back to the received bytes when a part stops mid-way, so a retry appends at the right offset', async () => {
    await put({ offset: 0, body: FIRST_PART });
    const partial = SECOND_PART.slice(0, 2);
    const request = httpRequest(`${baseUrl}/input?offset=${FIRST_PART.length}&mime=${ORIGINAL_MIME}`, { method: 'PUT' });
    request.on('error', () => undefined);
    request.write(partial);
    await expect.poll(async () => readFile(join(workDirectory, 'input'), 'utf8')).toBe(FIRST_PART + partial);
    request.destroy();
    await expect.poll(async () => readFile(join(workDirectory, 'input'), 'utf8')).toBe(FIRST_PART);
  });

  it('ignores a tiling that finishes after a delete, so its bands are not served after the wipe', async () => {
    const tilingGate = createGate();
    const gatedTiler: MediaTiler = async (input) => {
      await untilReleasedOrStopped({ released: tilingGate.promise, signal: input.signal });
      const path = join(input.directory, BAND_NAME);
      await writeFile(path, BAND_CONTENT);
      return [{ path, mime: BAND_MIME }];
    };
    const gated = mediaServerOf({ preparer, tiler: gatedTiler, workDirectory, machine: createPreparationMachine() });
    const gatedUrl = await startedOf({ mediaServer: gated });
    await fetch(`${gatedUrl}/input?offset=0&mime=${ORIGINAL_MIME}`, { method: 'PUT', body: ORIGINAL });
    const tiling = fetch(`${gatedUrl}/tiles`, {
      method: 'POST',
      body: JSON.stringify({ mime: ORIGINAL_MIME, size: ORIGINAL.length, bandCount: 1 }),
      headers: { 'content-type': 'application/json' },
    });
    await expect
      .poll(async () => ((await (await fetch(`${gatedUrl}/status`)).json()) as StatusBody).status)
      .toBe(PreparationStatus.Running);
    await fetch(`${gatedUrl}/`, { method: 'DELETE' });
    tilingGate.release();
    const tilingResponse = await tiling;
    const finalStatus = (await (await fetch(`${gatedUrl}/status`)).json()) as StatusBody;
    await gated.close();
    expect(tilingResponse.status).toBe(HttpStatus.Conflict);
    expect(finalStatus).toEqual({ status: PreparationStatus.Idle, reason: null, note: null, pageBatch: null, renditions: [] });
  });

  it('answers a delete only after the running preparation has stopped, so its tools cannot write into the wiped directory', async () => {
    let hasStopped = false;
    let markStarted = (): void => undefined;
    const hasStarted = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const abortablePreparer: MediaPreparation = async (input) => {
      if (input.signal === undefined) throw new Error('preparation without a signal');
      markStarted();
      await new Promise<void>((resolve) => input.signal?.addEventListener('abort', () => resolve(), { once: true }));
      hasStopped = true;
      return { renditions: [], note: null, pageBatch: null };
    };
    const abortable = mediaServerOf({ preparer: abortablePreparer, tiler, workDirectory, machine: createPreparationMachine() });
    const abortableUrl = await startedOf({ mediaServer: abortable });
    await fetch(`${abortableUrl}/input?offset=0&mime=${ORIGINAL_MIME}`, { method: 'PUT', body: ORIGINAL });
    await fetch(`${abortableUrl}/start`, {
      method: 'POST',
      body: JSON.stringify({ mime: ORIGINAL_MIME, size: ORIGINAL.length, extractText: false, fromPage: 1 }),
      headers: { 'content-type': 'application/json' },
    });
    await hasStarted;
    await fetch(`${abortableUrl}/`, { method: 'DELETE' });
    await abortable.close();
    expect(hasStopped).toBe(true);
  });
});
