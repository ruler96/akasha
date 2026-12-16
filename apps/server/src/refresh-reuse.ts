import type { OAuthHelpers } from '@cloudflare/workers-oauth-provider';
import { MILLISECONDS_PER_SECOND, REFRESH_TOKEN_TTL_SECONDS, TOKEN_ROUTE } from './constants';
import { claimRefreshToken, releaseRefreshToken } from './directory';
import { HttpMethod, HttpStatus } from './enums';
import { jsonResponse } from './responses';
import { sha256Hex } from './sha256-hex';
import { nowInstant } from './time';

const REFRESH_GRANT_TYPE = 'refresh_token';
const GRANT_TYPE_FIELD = 'grant_type';
const REFRESH_TOKEN_FIELD = 'refresh_token';
const TOKEN_PART_SEPARATOR = ':';
const TOKEN_PART_COUNT = 3;
const REUSE_BODY = { error: 'invalid_grant', error_description: 'Refresh token already used' };

type PresentedToken = { tokenHash: string; ownerId: string; grantId: string };

async function formOf({ request }: { request: Request }): Promise<FormData | null> {
  try {
    return await request.clone().formData();
  } catch {
    return null;
  }
}

async function presentedTokenOf({ request }: { request: Request }): Promise<PresentedToken | null> {
  const isTokenPost = request.method === HttpMethod.Post && new URL(request.url).pathname === TOKEN_ROUTE;
  if (!isTokenPost) return null;
  const form = await formOf({ request });
  if (form === null) return null;
  const [grantType, ...otherGrantTypes] = form.getAll(GRANT_TYPE_FIELD);
  const [token, ...otherTokens] = form.getAll(REFRESH_TOKEN_FIELD);
  const isSingleRefresh = grantType === REFRESH_GRANT_TYPE && otherGrantTypes.length === 0 && otherTokens.length === 0;
  if (!isSingleRefresh || typeof token !== 'string') return null;
  const parts = token.split(TOKEN_PART_SEPARATOR);
  const [ownerId, grantId] = parts;
  if (parts.length !== TOKEN_PART_COUNT || ownerId === undefined || grantId === undefined) return null;
  return { tokenHash: await sha256Hex({ text: token }), ownerId, grantId };
}

// NB ADR 0006: a refresh token is accepted once; presenting it again revokes the whole grant, whatever generation the library would still tolerate.
export async function serveWithRefreshGuard({
  request,
  env,
  helpers,
  serve,
}: {
  request: Request;
  env: Cloudflare.Env;
  helpers: OAuthHelpers;
  serve: (request: Request) => Promise<Response>;
}): Promise<Response> {
  const presented = await presentedTokenOf({ request });
  if (presented === null) return serve(request);
  const isFirstUse = await claimRefreshToken({
    directory: env.DIRECTORY,
    tokenHash: presented.tokenHash,
    grantId: presented.grantId,
    ownerId: presented.ownerId,
    at: nowInstant(),
    spentBefore: new Date(Date.now() - REFRESH_TOKEN_TTL_SECONDS * MILLISECONDS_PER_SECOND).toISOString(),
  });
  if (!isFirstUse) {
    await helpers.revokeGrant(presented.grantId, presented.ownerId);
    return jsonResponse({ body: REUSE_BODY, status: HttpStatus.BadRequest });
  }
  const response = await serve(request);
  if (!response.ok) await releaseRefreshToken({ directory: env.DIRECTORY, tokenHash: presented.tokenHash });
  return response;
}
