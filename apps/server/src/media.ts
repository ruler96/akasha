import {
  AgentRole,
  MEDIA_MAX_BYTES,
  MEDIA_SHA256_PATTERN,
  MediaBlobOutcomeKind,
  type MediaBlobBody,
  type MediaBlobWriteOutcome,
  type MediaBlobWriter,
} from '@akasha/core';
import { MEDIA_MIME_MAX_LENGTH, MEDIA_MIME_PATTERN, MEDIA_ROUTE, OWNER_SELECTION_LIMITED_MESSAGE } from './constants';
import { HttpHeader, HttpMethod, HttpStatus } from './enums';
import type { OpenBrain } from './types/brain-routing.types';
import type { ServerStores } from './types/server-stores.types';
import { isUploadPath, serveUpload } from './media-multipart';
import { jsonResponse, textResponse } from './responses';

const FORBIDDEN_TEXT = 'Forbidden';
const NOT_FOUND_TEXT = 'Not found';
const LENGTH_REQUIRED_TEXT = 'Content-Length is required';
const INVALID_LENGTH_TEXT = 'Invalid Content-Length';
const INVALID_TYPE_TEXT = 'Content-Type must be a media type';
const EMPTY_BODY_TEXT = 'Body is missing';
const TOO_LARGE_TEXT = 'Media is too large';
const MISMATCH_TEXT = 'Media does not match its sha256';
const STORAGE_UNAVAILABLE_TEXT = 'Media storage is unavailable';
const METHOD_NOT_ALLOWED_TEXT = 'Method not allowed';
const CORRUPT_MEDIA_MESSAGE = 'Stored media without content type';
const SANDBOX_POLICY = "default-src 'none'; sandbox";
const ATTACHMENT = 'attachment';
const NO_STORE = 'no-store';
const MEDIA_PATH_PREFIX = `${MEDIA_ROUTE}/`;

function sha256Of({ request }: { request: Request }): string | null {
  const { pathname } = new URL(request.url);
  if (!pathname.startsWith(MEDIA_PATH_PREFIX)) return null;
  const sha256 = pathname.slice(MEDIA_PATH_PREFIX.length);
  return MEDIA_SHA256_PATTERN.test(sha256) ? sha256 : null;
}

function declaredSizeOf({ request }: { request: Request }): number | Response {
  const declared = request.headers.get(HttpHeader.ContentLength);
  if (declared === null) return textResponse({ text: LENGTH_REQUIRED_TEXT, status: HttpStatus.LengthRequired });
  const size = Number(declared);
  if (!Number.isSafeInteger(size) || size < 0) return textResponse({ text: INVALID_LENGTH_TEXT, status: HttpStatus.BadRequest });
  if (size > MEDIA_MAX_BYTES) return textResponse({ text: TOO_LARGE_TEXT, status: HttpStatus.PayloadTooLarge });
  return size;
}

export async function storeMediaBlob({
  blobs,
  sha256,
  mime,
  body,
  register,
}: {
  blobs: MediaBlobWriter;
  sha256: string;
  mime: string;
  body: MediaBlobBody;
  register: ({ size }: { size: number }) => Promise<void>;
}): Promise<MediaBlobWriteOutcome> {
  const outcome = await blobs.write({ sha256, mime, body });
  if (outcome.kind !== MediaBlobOutcomeKind.Stored) return outcome;
  await register({ size: outcome.size });
  return outcome;
}

async function putMedia({
  request,
  stores,
  ownerId,
  brain,
  sha256,
}: {
  request: Request;
  stores: ServerStores;
  ownerId: string;
  brain: OpenBrain['brain'];
  sha256: string;
}): Promise<Response> {
  const size = declaredSizeOf({ request });
  if (size instanceof Response) return size;
  const mime = request.headers.get(HttpHeader.ContentType);
  if (mime === null || !isMediaMimeOf({ mime })) return textResponse({ text: INVALID_TYPE_TEXT, status: HttpStatus.BadRequest });
  if (request.body === null && size > 0) return textResponse({ text: EMPTY_BODY_TEXT, status: HttpStatus.BadRequest });
  const body = request.body === null ? null : request.body.pipeThrough(new FixedLengthStream(size));
  const outcome = await storeMediaBlob({
    blobs: stores.mediaBlobStoreOf({ ownerId }),
    sha256,
    mime,
    body,
    register: ({ size }) => brain.registerMedia({ sha256, mime, size }),
  });
  if (outcome.kind === MediaBlobOutcomeKind.Mismatch) return textResponse({ text: MISMATCH_TEXT, status: HttpStatus.UnprocessableEntity });
  if (outcome.kind === MediaBlobOutcomeKind.Failed)
    return textResponse({ text: STORAGE_UNAVAILABLE_TEXT, status: HttpStatus.ServiceUnavailable });
  return jsonResponse({ body: { sha256, size: outcome.size }, status: HttpStatus.Ok });
}

function isMediaMimeOf({ mime }: { mime: string }): boolean {
  return mime.length <= MEDIA_MIME_MAX_LENGTH && MEDIA_MIME_PATTERN.test(mime);
}

async function getMedia({ stores, ownerId, sha256 }: { stores: ServerStores; ownerId: string; sha256: string }): Promise<Response> {
  const object = await stores.mediaBlobStoreOf({ ownerId }).open({ sha256 });
  if (object === null) return textResponse({ text: NOT_FOUND_TEXT, status: HttpStatus.NotFound });
  if (object.mime === null) throw new Error(CORRUPT_MEDIA_MESSAGE);
  return new Response(object.body, {
    headers: {
      [HttpHeader.ContentType]: object.mime,
      [HttpHeader.ContentLength]: String(object.size),
      [HttpHeader.ContentDisposition]: ATTACHMENT,
      [HttpHeader.ContentSecurityPolicy]: SANDBOX_POLICY,
      [HttpHeader.CacheControl]: NO_STORE,
    },
  });
}

export function serveMedia({ request, stores, opened }: { request: Request; stores: ServerStores; opened: OpenBrain }): Promise<Response> {
  const { ownerId, brain, grant } = opened;
  if (grant.role !== AgentRole.Owner) return Promise.resolve(textResponse({ text: FORBIDDEN_TEXT, status: HttpStatus.Forbidden }));
  const isLimitedOwner = grant.allowedBoxes !== null;
  if (isLimitedOwner) return Promise.resolve(textResponse({ text: OWNER_SELECTION_LIMITED_MESSAGE, status: HttpStatus.Forbidden }));
  if (isUploadPath({ pathname: new URL(request.url).pathname, prefix: MEDIA_PATH_PREFIX })) {
    return serveUpload({ request, stores, opened, prefix: MEDIA_PATH_PREFIX });
  }
  const sha256 = sha256Of({ request });
  if (sha256 === null) return Promise.resolve(textResponse({ text: NOT_FOUND_TEXT, status: HttpStatus.NotFound }));
  if (request.method === HttpMethod.Put) return putMedia({ request, stores, ownerId, brain, sha256 });
  if (request.method === HttpMethod.Get) return getMedia({ stores, ownerId, sha256 });
  return Promise.resolve(textResponse({ text: METHOD_NOT_ALLOWED_TEXT, status: HttpStatus.MethodNotAllowed }));
}
