import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readdir, rm, stat, truncate } from 'node:fs/promises';
import { createServer, type IncomingMessage, type RequestListener, type ServerResponse } from 'node:http';
import { basename, join } from 'node:path';
import { Transform, type TransformCallback } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { FILE_MODE } from '@akasha/core';
import { PDF_FIRST_PAGE, type MediaPreparation, type MediaTiler } from '@akasha/media-preparer';
import {
  BASE_URL,
  HttpHeader,
  HttpStatus,
  INPUT_FILE_NAME,
  INPUT_LABEL,
  JSON_CONTENT_TYPE,
  NOT_TCP_ADDRESS_MESSAGE,
  OFFSET_PARAMETER,
  PreparationStatus,
  RENDITIONS_DIRECTORY_NAME,
  RENDITION_ROUTE_PREFIX,
  Route,
  START_BODY_MAX_BYTES,
  UPLOAD_MAX_BYTES,
} from '../constants';
import type { MediaServer } from '../media-server-port';
import { isTilesRequest, routeUrlOf, startRequestGuardOf } from './media-rules';
import type { StartRequest } from '../types/media-rules.types';
import type { Rendition } from '../types/media-service.types';
import type { PreparationMachine } from '../types/preparation-machine.types';

const isStartRequest = startRequestGuardOf({ firstPage: PDF_FIRST_PAGE });

class UploadTooLargeError extends Error {}

function uploadLimitOf({ remainingBytes }: { remainingBytes: number }): Transform {
  let passedBytes = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding: BufferEncoding, callback: TransformCallback) {
      passedBytes += chunk.length;
      if (passedBytes > remainingBytes) return callback(new UploadTooLargeError());
      callback(null, chunk);
    },
  });
}

function settledOf(work: Promise<unknown>): Promise<void> {
  return work.then(
    () => undefined,
    () => undefined,
  );
}

function sendJson({ response, status, body }: { response: ServerResponse; status: HttpStatus; body: unknown }): void {
  response.writeHead(status, { [HttpHeader.ContentType]: JSON_CONTENT_TYPE });
  response.end(JSON.stringify(body));
}

function sendStatus({ response, status }: { response: ServerResponse; status: HttpStatus }): void {
  response.writeHead(status);
  response.end();
}

class BodyTooLargeError extends Error {}

async function readJson({ request, maxBytes }: { request: IncomingMessage; maxBytes: number }): Promise<unknown> {
  const chunks: Buffer[] = [];
  let receivedBytes = 0;
  for await (const chunk of request) {
    receivedBytes += (chunk as Buffer).length;
    if (receivedBytes > maxBytes) throw new BodyTooLargeError(`body is over ${maxBytes} bytes`);
    chunks.push(chunk as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function describeFailure(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function publishedOf({ name, mime, size }: Rendition): { name: string; mime: string; size: number } {
  return { name, mime, size };
}

function mediaListenerOf({
  preparer,
  tiler,
  workDirectory,
  uploadMaxBytes = UPLOAD_MAX_BYTES,
  machine,
}: {
  preparer: MediaPreparation;
  tiler: MediaTiler;
  workDirectory: string;
  uploadMaxBytes?: number;
  machine: PreparationMachine;
}): RequestListener {
  const inputPath = join(workDirectory, INPUT_FILE_NAME);
  const renditionsDirectory = join(workDirectory, RENDITIONS_DIRECTORY_NAME);

  async function receiveInput({ request, response, offset }: { request: IncomingMessage; response: ServerResponse; offset: number }) {
    if (!machine.canReceive({ offset }))
      return sendJson({ response, status: HttpStatus.Conflict, body: { receivedBytes: machine.current().receivedBytes } });
    machine.beginUpload();
    try {
      await mkdir(workDirectory, { recursive: true });
      await pipeline(
        request,
        uploadLimitOf({ remainingBytes: uploadMaxBytes - machine.current().receivedBytes }),
        createWriteStream(inputPath, { flags: 'a', mode: FILE_MODE }),
      );
      machine.completeUpload({ receivedBytes: (await stat(inputPath)).size });
    } catch (error) {
      await truncate(inputPath, machine.current().receivedBytes);
      if (error instanceof UploadTooLargeError) return sendStatus({ response, status: HttpStatus.PayloadTooLarge });
      return sendStatus({ response, status: HttpStatus.InternalServerError });
    } finally {
      machine.cancelUpload();
    }
    return sendJson({ response, status: HttpStatus.Ok, body: { receivedBytes: machine.current().receivedBytes } });
  }

  async function prepare({
    mime,
    size,
    extractText,
    fromPage,
    generation,
    signal,
  }: StartRequest & { generation: number; signal: AbortSignal }): Promise<void> {
    try {
      await mkdir(renditionsDirectory, { recursive: true });
      const input = { inputPath, mime, size, label: INPUT_LABEL, directory: renditionsDirectory, extractText, fromPage, signal };
      const { renditions: produced, note, pageBatch } = await preparer(input);
      const renditions = await renditionsOf({ produced });
      machine.completePreparation({ generation, renditions, note, pageBatch });
    } catch (error) {
      machine.failPreparation({ generation, reason: describeFailure(error) });
    }
  }

  async function renditionsOf({ produced }: { produced: { path: string; mime: string }[] }): Promise<Rendition[]> {
    return Promise.all(
      produced.map(async ({ path, mime: renditionMime }) => ({
        name: basename(path),
        mime: renditionMime,
        size: (await stat(path)).size,
        path,
      })),
    );
  }

  async function tiles({ request, response }: { request: IncomingMessage; response: ServerResponse }) {
    const body = await readJson({ request, maxBytes: START_BODY_MAX_BYTES }).catch(() => null);
    if (!isTilesRequest(body)) return sendStatus({ response, status: HttpStatus.BadRequest });
    if (!machine.canTile({ size: body.size }))
      return sendJson({ response, status: HttpStatus.Conflict, body: { receivedBytes: machine.current().receivedBytes } });
    const generation = machine.markRunning();
    const controller = new AbortController();
    const tiling = mkdir(renditionsDirectory, { recursive: true }).then(() =>
      tiler({
        inputPath,
        mime: body.mime,
        size: body.size,
        label: INPUT_LABEL,
        directory: renditionsDirectory,
        bandCount: body.bandCount,
        signal: controller.signal,
      }),
    );
    machine.attachWork({ work: { controller, settled: settledOf(tiling) } });
    try {
      const produced = await tiling;
      const renditions = await renditionsOf({ produced });
      if (machine.isStale({ generation }))
        return sendJson({ response, status: HttpStatus.Conflict, body: { receivedBytes: machine.current().receivedBytes } });
      machine.completeTiling({ generation, renditions });
      return sendJson({ response, status: HttpStatus.Ok, body: { renditions: renditions.map(publishedOf) } });
    } catch (error) {
      if (machine.isStale({ generation }))
        return sendJson({ response, status: HttpStatus.Conflict, body: { receivedBytes: machine.current().receivedBytes } });
      const reason = describeFailure(error);
      machine.failPreparation({ generation, reason });
      return sendJson({ response, status: HttpStatus.UnprocessableEntity, body: { reason } });
    }
  }

  async function start({ request, response }: { request: IncomingMessage; response: ServerResponse }) {
    const body = await readJson({ request, maxBytes: START_BODY_MAX_BYTES }).catch(() => null);
    if (!isStartRequest(body)) return sendStatus({ response, status: HttpStatus.BadRequest });
    if (!machine.canStart({ size: body.size, fromPage: body.fromPage }))
      return sendJson({ response, status: HttpStatus.Conflict, body: { receivedBytes: machine.current().receivedBytes } });
    const generation = machine.markRunning();
    const controller = new AbortController();
    machine.attachWork({
      work: {
        controller,
        settled: settledOf(
          prepare({
            mime: body.mime,
            size: body.size,
            extractText: body.extractText,
            fromPage: body.fromPage,
            generation,
            signal: controller.signal,
          }),
        ),
      },
    });
    return sendJson({ response, status: HttpStatus.Accepted, body: { status: PreparationStatus.Running } });
  }

  function reportStatus(response: ServerResponse): void {
    const { status, reason, note, pageBatch, renditions } = machine.current();
    sendJson({
      response,
      status: HttpStatus.Ok,
      body: { status, reason, note, pageBatch, renditions: renditions.map(publishedOf) },
    });
  }

  function sendRendition({ response, name }: { response: ServerResponse; name: string }): void {
    const rendition = machine.current().renditions.find((candidate) => candidate.name === name);
    if (rendition === undefined) return sendStatus({ response, status: HttpStatus.NotFound });
    response.writeHead(HttpStatus.Ok, { [HttpHeader.ContentType]: rendition.mime, [HttpHeader.ContentLength]: rendition.size });
    const stream = createReadStream(rendition.path);
    stream.on('error', () => response.destroy());
    stream.pipe(response);
  }

  async function emptyWorkDirectory(): Promise<void> {
    await mkdir(workDirectory, { recursive: true });
    const names = await readdir(workDirectory);
    await Promise.all(names.map((name) => rm(join(workDirectory, name), { recursive: true, force: true })));
  }

  async function wipe(response: ServerResponse): Promise<void> {
    const work = machine.startWipe();
    if (work !== null) {
      work.controller.abort();
      await work.settled;
    }
    await emptyWorkDirectory();
    machine.finishWipe();
    sendStatus({ response, status: HttpStatus.Ok });
  }

  async function route({ request, response }: { request: IncomingMessage; response: ServerResponse }): Promise<void> {
    const url = routeUrlOf({ url: request.url, baseUrl: BASE_URL });
    const method = request.method;
    if (method === 'PUT' && url.pathname === Route.Input) {
      const offset = Number(url.searchParams.get(OFFSET_PARAMETER));
      if (!Number.isInteger(offset) || offset < 0) return sendStatus({ response, status: HttpStatus.BadRequest });
      return receiveInput({ request, response, offset });
    }
    if (method === 'POST' && url.pathname === Route.Start) return start({ request, response });
    if (method === 'POST' && url.pathname === Route.Tiles) return tiles({ request, response });
    if (method === 'GET' && url.pathname === Route.Status) return reportStatus(response);
    if (method === 'GET' && url.pathname.startsWith(RENDITION_ROUTE_PREFIX)) {
      return sendRendition({ response, name: decodeURIComponent(url.pathname.slice(RENDITION_ROUTE_PREFIX.length)) });
    }
    if (method === 'DELETE' && url.pathname === Route.Root) return wipe(response);
    return sendStatus({ response, status: HttpStatus.NotFound });
  }

  return (request, response) => {
    route({ request, response }).catch(() => {
      if (response.headersSent) return response.destroy();
      sendStatus({ response, status: HttpStatus.BadRequest });
    });
  };
}

export function mediaServerOf({
  preparer,
  tiler,
  workDirectory,
  uploadMaxBytes = UPLOAD_MAX_BYTES,
  machine,
}: {
  preparer: MediaPreparation;
  tiler: MediaTiler;
  workDirectory: string;
  uploadMaxBytes?: number;
  machine: PreparationMachine;
}): MediaServer {
  const server = createServer(mediaListenerOf({ preparer, tiler, workDirectory, uploadMaxBytes, machine }));
  return {
    listen: ({ port }) =>
      new Promise<number>((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, () => {
          server.off('error', reject);
          const address = server.address();
          if (address === null || typeof address === 'string') return reject(new Error(NOT_TCP_ADDRESS_MESSAGE));
          resolve(address.port);
        });
      }),
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
