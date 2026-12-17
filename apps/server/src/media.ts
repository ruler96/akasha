import { AgentRole, MEDIA_MAX_BYTES, MEDIA_SHA256_PATTERN } from '@akasha/core';
import { MEDIA_MIME_MAX_LENGTH, MEDIA_MIME_PATTERN, MEDIA_ROUTE, OWNER_SELECTION_LIMITED_MESSAGE } from './constants';
import { HttpHeader, HttpMethod, HttpStatus } from './enums';
import type { OpenBrain } from './brain-routing';
import { mediaKeyOf } from './media-key';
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

async function putMedia({
  request,
  env,
  ownerId,
  brain,
  sha256,
}: {
  request: Request;
  env: Cloudflare.Env;
  ownerId: string;
  brain: OpenBrain['brain'];
  sha256: string;
}): Promise<Response> {
  const size = declaredSizeOf({ request });
  if (size instanceof Response) return size;
  const mime = request.headers.get(HttpHeader.ContentType);
  const isMime = mime !== null && mime.length <= MEDIA_MIME_MAX_LENGTH && MEDIA_MIME_PATTERN.test(mime);
  if (!isMime) return textResponse({ text: INVALID_TYPE_TEXT, status: HttpStatus.BadRequest });
  if (request.body === null && size > 0) return textResponse({ text: EMPTY_BODY_TEXT, status: HttpStatus.BadRequest });
  const body = request.body === null ? null : request.body.pipeThrough(new FixedLengthStream(size));
  const stored = await env.MEDIA.put(mediaKeyOf({ ownerId, sha256 }), body, { sha256, httpMetadata: { contentType: mime } }).catch(
    () => null,
  );
  if (stored === null) return textResponse({ text: MISMATCH_TEXT, status: HttpStatus.UnprocessableEntity });
  await brain.registerMedia({ sha256, mime, size: stored.size });
  return jsonResponse({ body: { sha256, size: stored.size }, status: HttpStatus.Ok });
}

async function getMedia({ env, ownerId, sha256 }: { env: Cloudflare.Env; ownerId: string; sha256: string }): Promise<Response> {
  const object = await env.MEDIA.get(mediaKeyOf({ ownerId, sha256 }));
  if (object === null) return textResponse({ text: NOT_FOUND_TEXT, status: HttpStatus.NotFound });
  const contentType = object.httpMetadata?.contentType;
  if (contentType === undefined) throw new Error(CORRUPT_MEDIA_MESSAGE);
  return new Response(object.body, {
    headers: {
      [HttpHeader.ContentType]: contentType,
      [HttpHeader.ContentLength]: String(object.size),
      [HttpHeader.ContentDisposition]: ATTACHMENT,
      [HttpHeader.ContentSecurityPolicy]: SANDBOX_POLICY,
      [HttpHeader.CacheControl]: NO_STORE,
    },
  });
}

export function serveMedia({ request, env, opened }: { request: Request; env: Cloudflare.Env; opened: OpenBrain }): Promise<Response> {
  const { ownerId, brain, grant } = opened;
  if (grant.role !== AgentRole.Owner) return Promise.resolve(textResponse({ text: FORBIDDEN_TEXT, status: HttpStatus.Forbidden }));
  const isLimitedOwner = grant.allowedBoxes !== null;
  if (isLimitedOwner) return Promise.resolve(textResponse({ text: OWNER_SELECTION_LIMITED_MESSAGE, status: HttpStatus.Forbidden }));
  if (isUploadPath({ pathname: new URL(request.url).pathname, prefix: MEDIA_PATH_PREFIX })) {
    return serveUpload({ request, env, opened, prefix: MEDIA_PATH_PREFIX });
  }
  const sha256 = sha256Of({ request });
  if (sha256 === null) return Promise.resolve(textResponse({ text: NOT_FOUND_TEXT, status: HttpStatus.NotFound }));
  if (request.method === HttpMethod.Put) return putMedia({ request, env, ownerId, brain, sha256 });
  if (request.method === HttpMethod.Get) return getMedia({ env, ownerId, sha256 });
  return Promise.resolve(textResponse({ text: METHOD_NOT_ALLOWED_TEXT, status: HttpStatus.MethodNotAllowed }));
}
