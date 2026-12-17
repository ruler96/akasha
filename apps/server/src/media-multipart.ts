import { MEDIA_MULTIPART_MAX_BYTES, MEDIA_MULTIPART_MAX_PARTS, MEDIA_PART_MAX_BYTES, MEDIA_SHA256_PATTERN } from '@akasha/core';
import { z } from 'zod';
import type { OpenBrain } from './brain-routing';
import { MEDIA_MIME_MAX_LENGTH, MEDIA_MIME_PATTERN, MEDIA_UPLOAD_ID_MAX_LENGTH, MEDIA_UPLOADS_SEGMENT } from './constants';
import { HttpHeader, HttpMethod, HttpStatus } from './enums';
import { mediaKeyOf, stagingKeyOf } from './media-key';
import { readJsonBody } from './request-body';
import { jsonResponse, textResponse } from './responses';

export enum UploadStep {
  Create = 'create',
  Part = 'part',
  Complete = 'complete',
  Abort = 'abort',
}

export type UploadRoute = { sha256: string; step: UploadStep; uploadId: string | null; partNumber: number | null };

const COMPLETE_SEGMENT = 'complete';
const SEGMENT_SEPARATOR = '/';
const DECIMAL_PATTERN = /^[1-9][0-9]*$/;
const DIGEST_ALGORITHM = 'SHA-256';
const HEX_RADIX = 16;
const HEX_BYTE_WIDTH = 2;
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

export function uploadRouteOf({ pathname, prefix, method }: { pathname: string; prefix: string; method: string }): UploadRoute | null {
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

function hexOf({ digest }: { digest: ArrayBuffer }): string {
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(HEX_RADIX).padStart(HEX_BYTE_WIDTH, '0')).join('');
}

function uploadNotFound(): Response {
  return textResponse({ text: UPLOAD_NOT_FOUND_TEXT, status: HttpStatus.NotFound });
}

async function createUpload({
  request,
  env,
  ownerId,
  sha256,
}: {
  request: Request;
  env: Cloudflare.Env;
  ownerId: string;
  sha256: string;
}): Promise<Response> {
  const mime = request.headers.get(HttpHeader.ContentType);
  const isMime = mime !== null && mime.length <= MEDIA_MIME_MAX_LENGTH && MEDIA_MIME_PATTERN.test(mime);
  if (!isMime) return textResponse({ text: INVALID_TYPE_TEXT, status: HttpStatus.BadRequest });
  const upload = await env.MEDIA.createMultipartUpload(stagingKeyOf({ ownerId, sha256 }), { httpMetadata: { contentType: mime } });
  return jsonResponse({ body: { uploadId: upload.uploadId }, status: HttpStatus.Ok });
}

async function putPart({
  request,
  env,
  ownerId,
  route,
}: {
  request: Request;
  env: Cloudflare.Env;
  ownerId: string;
  route: UploadRoute;
}): Promise<Response> {
  const { sha256, uploadId, partNumber } = route;
  if (uploadId === null || partNumber === null || request.body === null) return uploadNotFound();
  if (partNumber > MEDIA_MULTIPART_MAX_PARTS) return textResponse({ text: INVALID_PART_TEXT, status: HttpStatus.BadRequest });
  const size = declaredPartSizeOf({ request });
  if (size instanceof Response) return size;
  const body = request.body.pipeThrough(new FixedLengthStream(size));
  const part = await env.MEDIA.resumeMultipartUpload(stagingKeyOf({ ownerId, sha256 }), uploadId)
    .uploadPart(partNumber, body)
    .catch(() => null);
  if (part === null) return uploadNotFound();
  return jsonResponse({ body: { partNumber: part.partNumber, etag: part.etag }, status: HttpStatus.Ok });
}

async function digestOf({ object }: { object: R2ObjectBody }): Promise<string> {
  const { DigestStream: WorkerDigestStream } = crypto as Crypto & { DigestStream: typeof DigestStream };
  const digestStream = new WorkerDigestStream(DIGEST_ALGORITHM);
  await object.body.pipeTo(digestStream);
  return hexOf({ digest: await digestStream.digest });
}

// NB ADR 0010: a multipart object is hashed while it is still under its staging key and copied to the media key only when the digest equals the sha256 in the path, so no unverified bytes ever sit under a media key.
async function completeUpload({
  request,
  env,
  ownerId,
  brain,
  route,
}: {
  request: Request;
  env: Cloudflare.Env;
  ownerId: string;
  brain: OpenBrain['brain'];
  route: UploadRoute;
}): Promise<Response> {
  const { sha256, uploadId } = route;
  const body = await readJsonBody({ request, schema: completeBodySchema });
  if (uploadId === null) return uploadNotFound();
  if (body === null) return textResponse({ text: INVALID_PARTS_TEXT, status: HttpStatus.BadRequest });
  const stagingKey = stagingKeyOf({ ownerId, sha256 });
  const assembled = await env.MEDIA.resumeMultipartUpload(stagingKey, uploadId)
    .complete(body.parts)
    .catch(() => null);
  if (assembled === null) return uploadNotFound();
  const stored = await env.MEDIA.get(stagingKey);
  if (stored === null) return uploadNotFound();
  const contentType = stored.httpMetadata?.contentType;
  if (contentType === undefined) {
    await env.MEDIA.delete(stagingKey);
    throw new Error(CORRUPT_MEDIA_MESSAGE);
  }
  if (stored.size > MEDIA_MULTIPART_MAX_BYTES) {
    await env.MEDIA.delete(stagingKey);
    return textResponse({ text: TOO_LARGE_TEXT, status: HttpStatus.PayloadTooLarge });
  }
  if ((await digestOf({ object: stored })) !== sha256) {
    await env.MEDIA.delete(stagingKey);
    return textResponse({ text: MISMATCH_TEXT, status: HttpStatus.UnprocessableEntity });
  }
  const verified = await env.MEDIA.get(stagingKey);
  if (verified === null) return uploadNotFound();
  await env.MEDIA.put(mediaKeyOf({ ownerId, sha256 }), verified.body, { sha256, httpMetadata: { contentType } });
  await env.MEDIA.delete(stagingKey);
  await brain.registerMedia({ sha256, mime: contentType, size: stored.size });
  return jsonResponse({ body: { sha256, size: stored.size }, status: HttpStatus.Ok });
}

async function abortUpload({ env, ownerId, route }: { env: Cloudflare.Env; ownerId: string; route: UploadRoute }): Promise<Response> {
  const { sha256, uploadId } = route;
  if (uploadId === null) return uploadNotFound();
  const aborted = await env.MEDIA.resumeMultipartUpload(stagingKeyOf({ ownerId, sha256 }), uploadId)
    .abort()
    .then(() => true)
    .catch(() => false);
  if (!aborted) return uploadNotFound();
  return jsonResponse({ body: { aborted: true }, status: HttpStatus.Ok });
}

export function serveUpload({
  request,
  env,
  opened,
  prefix,
}: {
  request: Request;
  env: Cloudflare.Env;
  opened: OpenBrain;
  prefix: string;
}): Promise<Response> {
  const { ownerId, brain } = opened;
  const route = uploadRouteOf({ pathname: new URL(request.url).pathname, prefix, method: request.method });
  if (route === null) return Promise.resolve(textResponse({ text: NOT_FOUND_TEXT, status: HttpStatus.NotFound }));
  if (route.step === UploadStep.Create) return createUpload({ request, env, ownerId, sha256: route.sha256 });
  if (route.step === UploadStep.Part) return putPart({ request, env, ownerId, route });
  if (route.step === UploadStep.Complete) return completeUpload({ request, env, ownerId, brain, route });
  return abortUpload({ env, ownerId, route });
}
