import {
  MediaBlobOutcomeKind,
  MediaUploadOutcomeKind,
  MEDIA_MULTIPART_MAX_BYTES,
  MEDIA_MULTIPART_MAX_PARTS,
  MEDIA_PART_MAX_BYTES,
  MEDIA_SHA256_PATTERN,
} from '@akasha/core';
import { z } from 'zod';
import { type OpenBrain } from './types/brain-routing.types';
import { MEDIA_MIME_MAX_LENGTH, MEDIA_MIME_PATTERN, MEDIA_UPLOAD_ID_MAX_LENGTH, MEDIA_UPLOADS_SEGMENT } from './constants';
import { HttpHeader, HttpMethod, HttpStatus } from './enums';
import { type ServerStores } from './types/server-stores.types';
import { isRefusedUpload } from './media-upload-failure';
import { readJsonBody } from './request-body';
import { jsonResponse, textResponse } from './responses';
import type { UploadRoute } from './types/media-multipart.types';

export enum UploadStep {
  Create = 'create',
  Part = 'part',
  Complete = 'complete',
  Abort = 'abort',
}

const COMPLETE_SEGMENT = 'complete';
const SEGMENT_SEPARATOR = '/';
const DECIMAL_PATTERN = /^[1-9][0-9]*$/;
const NOT_FOUND_TEXT = 'Not found';
const UPLOAD_NOT_FOUND_TEXT = 'Upload not found';
const LENGTH_REQUIRED_TEXT = 'Content-Length is required';
const INVALID_LENGTH_TEXT = 'Invalid Content-Length';
const INVALID_TYPE_TEXT = 'Content-Type must be a media type';
const INVALID_PART_TEXT = 'Invalid part number';
const INVALID_PARTS_TEXT = 'Invalid parts';
const PART_TOO_LARGE_TEXT = 'Part is too large';
const TOO_LARGE_TEXT = 'Media is too large';
const MISMATCH_TEXT = 'Media does not match its sha256';
const CORRUPT_MEDIA_MESSAGE = 'Stored media without content type';
const STORAGE_UNAVAILABLE_TEXT = 'Media storage is unavailable';

const completeBodySchema = z.object({
  parts: z
    .array(z.object({ partNumber: z.number().int().min(1).max(MEDIA_MULTIPART_MAX_PARTS), etag: z.string().min(1) }))
    .min(1)
    .max(MEDIA_MULTIPART_MAX_PARTS),
});

function uploadIdOf({ segment }: { segment: string }): string | null {
  try {
    const uploadId = decodeURIComponent(segment);
    return uploadId.length <= MEDIA_UPLOAD_ID_MAX_LENGTH ? uploadId : null;
  } catch {
    return null;
  }
}

function stepOf({ method, tail }: { method: string; tail: string | undefined }): { step: UploadStep; partNumber: number | null } | null {
  if (tail === undefined && method === HttpMethod.Delete) return { step: UploadStep.Abort, partNumber: null };
  if (tail === COMPLETE_SEGMENT && method === HttpMethod.Post) return { step: UploadStep.Complete, partNumber: null };
  if (tail !== undefined && DECIMAL_PATTERN.test(tail) && method === HttpMethod.Put)
    return { step: UploadStep.Part, partNumber: Number(tail) };
  return null;
}

function uploadRouteOf({ pathname, prefix, method }: { pathname: string; prefix: string; method: string }): UploadRoute | null {
  const [sha256, uploads, uploadSegment, tail, ...rest] = pathname.slice(prefix.length).split(SEGMENT_SEPARATOR);
  const isUploadPath = sha256 !== undefined && MEDIA_SHA256_PATTERN.test(sha256) && uploads === MEDIA_UPLOADS_SEGMENT && rest.length === 0;
  if (!isUploadPath) return null;
  if (uploadSegment === undefined) {
    return method === HttpMethod.Post ? { sha256, step: UploadStep.Create, uploadId: null, partNumber: null } : null;
  }
  const uploadId = uploadIdOf({ segment: uploadSegment });
  const step = stepOf({ method, tail });
  if (uploadId === null || step === null) return null;
  return { sha256, uploadId, ...step };
}

export function isUploadPath({ pathname, prefix }: { pathname: string; prefix: string }): boolean {
  const [, uploads] = pathname.slice(prefix.length).split(SEGMENT_SEPARATOR);
  return uploads === MEDIA_UPLOADS_SEGMENT;
}

function declaredPartSizeOf({ request }: { request: Request }): number | Response {
  const declared = request.headers.get(HttpHeader.ContentLength);
  if (declared === null) return textResponse({ text: LENGTH_REQUIRED_TEXT, status: HttpStatus.LengthRequired });
  const size = Number(declared);
  if (!Number.isSafeInteger(size) || size <= 0) return textResponse({ text: INVALID_LENGTH_TEXT, status: HttpStatus.BadRequest });
  if (size > MEDIA_PART_MAX_BYTES) return textResponse({ text: PART_TOO_LARGE_TEXT, status: HttpStatus.PayloadTooLarge });
  return size;
}

function storageUnavailable(): Response {
  return textResponse({ text: STORAGE_UNAVAILABLE_TEXT, status: HttpStatus.ServiceUnavailable });
}

function uploadFailureResponseOf({ errorCode }: { errorCode: number | null }): Response {
  return isRefusedUpload({ errorCode }) ? uploadNotFound() : storageUnavailable();
}

function uploadNotFound(): Response {
  return textResponse({ text: UPLOAD_NOT_FOUND_TEXT, status: HttpStatus.NotFound });
}

async function createUpload({
  request,
  stores,
  ownerId,
  sha256,
}: {
  request: Request;
  stores: ServerStores;
  ownerId: string;
  sha256: string;
}): Promise<Response> {
  const mime = request.headers.get(HttpHeader.ContentType);
  const isMime = mime !== null && mime.length <= MEDIA_MIME_MAX_LENGTH && MEDIA_MIME_PATTERN.test(mime);
  if (!isMime) return textResponse({ text: INVALID_TYPE_TEXT, status: HttpStatus.BadRequest });
  const uploadId = await stores.mediaBlobStoreOf({ ownerId }).startUpload({ sha256, mime });
  return jsonResponse({ body: { uploadId }, status: HttpStatus.Ok });
}

async function putPart({
  request,
  stores,
  ownerId,
  route,
}: {
  request: Request;
  stores: ServerStores;
  ownerId: string;
  route: UploadRoute;
}): Promise<Response> {
  const { sha256, uploadId, partNumber } = route;
  if (uploadId === null || partNumber === null || request.body === null) return uploadNotFound();
  if (partNumber > MEDIA_MULTIPART_MAX_PARTS) return textResponse({ text: INVALID_PART_TEXT, status: HttpStatus.BadRequest });
  const size = declaredPartSizeOf({ request });
  if (size instanceof Response) return size;
  const body = request.body.pipeThrough(new FixedLengthStream(size));
  const outcome = await stores.mediaBlobStoreOf({ ownerId }).uploadPart({ sha256, uploadId, partNumber, body });
  if (outcome.kind === MediaUploadOutcomeKind.Failed) return uploadFailureResponseOf({ errorCode: outcome.errorCode });
  return jsonResponse({ body: { partNumber: outcome.part.partNumber, etag: outcome.part.etag }, status: HttpStatus.Ok });
}

// NB ADR 0010: a multipart object is streamed once from its staging key to the media key with the sha256 in the path, which the storage verifies on write, so no unverified bytes ever sit under a media key.
async function completeUpload({
  request,
  stores,
  ownerId,
  brain,
  route,
}: {
  request: Request;
  stores: ServerStores;
  ownerId: string;
  brain: OpenBrain['brain'];
  route: UploadRoute;
}): Promise<Response> {
  const { sha256, uploadId } = route;
  const body = await readJsonBody({ request, schema: completeBodySchema });
  if (uploadId === null) return uploadNotFound();
  if (body === null) return textResponse({ text: INVALID_PARTS_TEXT, status: HttpStatus.BadRequest });
  const blobs = stores.mediaBlobStoreOf({ ownerId });
  const assembly = await blobs.completeUpload({ sha256, uploadId, parts: body.parts });
  if (assembly.kind === MediaUploadOutcomeKind.Failed) return uploadFailureResponseOf({ errorCode: assembly.errorCode });
  const stored = await blobs.openStaged({ sha256 });
  if (stored === null) return uploadNotFound();
  if (stored.mime === null) {
    await blobs.deleteStaged({ sha256 });
    throw new Error(CORRUPT_MEDIA_MESSAGE);
  }
  if (stored.size > MEDIA_MULTIPART_MAX_BYTES) {
    await blobs.deleteStaged({ sha256 });
    return textResponse({ text: TOO_LARGE_TEXT, status: HttpStatus.PayloadTooLarge });
  }
  const outcome = await blobs.write({ sha256, mime: stored.mime, body: stored.body });
  await blobs.deleteStaged({ sha256 });
  if (outcome.kind === MediaBlobOutcomeKind.Mismatch) return textResponse({ text: MISMATCH_TEXT, status: HttpStatus.UnprocessableEntity });
  if (outcome.kind === MediaBlobOutcomeKind.Failed) return storageUnavailable();
  await brain.registerMedia({ sha256, mime: stored.mime, size: outcome.size });
  return jsonResponse({ body: { sha256, size: outcome.size }, status: HttpStatus.Ok });
}

async function abortUpload({ stores, ownerId, route }: { stores: ServerStores; ownerId: string; route: UploadRoute }): Promise<Response> {
  const { sha256, uploadId } = route;
  if (uploadId === null) return uploadNotFound();
  const abortion = await stores.mediaBlobStoreOf({ ownerId }).abortUpload({ sha256, uploadId });
  if (abortion.kind === MediaUploadOutcomeKind.Failed) return uploadFailureResponseOf({ errorCode: abortion.errorCode });
  return jsonResponse({ body: { aborted: true }, status: HttpStatus.Ok });
}

export function serveUpload({
  request,
  stores,
  opened,
  prefix,
}: {
  request: Request;
  stores: ServerStores;
  opened: OpenBrain;
  prefix: string;
}): Promise<Response> {
  const { ownerId, brain } = opened;
  const route = uploadRouteOf({ pathname: new URL(request.url).pathname, prefix, method: request.method });
  if (route === null) return Promise.resolve(textResponse({ text: NOT_FOUND_TEXT, status: HttpStatus.NotFound }));
  if (route.step === UploadStep.Create) return createUpload({ request, stores, ownerId, sha256: route.sha256 });
  if (route.step === UploadStep.Part) return putPart({ request, stores, ownerId, route });
  if (route.step === UploadStep.Complete) return completeUpload({ request, stores, ownerId, brain, route });
  return abortUpload({ stores, ownerId, route });
}
