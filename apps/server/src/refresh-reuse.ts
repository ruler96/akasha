import type { OAuthHelpers } from '@cloudflare/workers-oauth-provider';
import { MILLISECONDS_PER_SECOND, REFRESH_TOKEN_IDLE_SECONDS, TOKEN_ROUTE } from './constants';
import { claimRefreshToken, releaseRefreshToken } from './directory';
import { HttpMethod, HttpStatus } from './enums';
import { revokeGrantWithBoxes } from './grants';
import { issuedTokenPartsOf, TOKEN_PART_SEPARATOR } from './issued-token';
import { jsonResponse } from './responses';
import { sha256Hex } from './sha256-hex';
import { nowInstant } from './time';

const REFRESH_GRANT_TYPE = 'refresh_token';
const GRANT_TYPE_FIELD = 'grant_type';
const REFRESH_TOKEN_FIELD = 'refresh_token';
const GRANT_KEY_PREFIX = 'grant';
const REUSE_BODY = { error: 'invalid_grant', error_description: 'Refresh token already used' };

type PresentedToken = { tokenHash: string; ownerId: string; grantId: string };
type StoredGrant = { refreshTokenId?: string; previousRefreshTokenId?: string };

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
  const parts = issuedTokenPartsOf({ token });
  if (parts === null) return null;
  return { tokenHash: await sha256Hex({ text: token }), ...parts };
}

async function isIssuedToken({ env, presented }: { env: Cloudflare.Env; presented: PresentedToken }): Promise<boolean> {
  const grantKey = [GRANT_KEY_PREFIX, presented.ownerId, presented.grantId].join(TOKEN_PART_SEPARATOR);
  const grant = await env.OAUTH_KV.get<StoredGrant>(grantKey, { type: 'json' });
  if (grant === null) return false;
  return grant.refreshTokenId === presented.tokenHash || grant.previousRefreshTokenId === presented.tokenHash;
}

// NB ADR 0006: a refresh token is accepted once; presenting it again revokes the grant only when the token is one the grant issued, so a forged token cannot revoke anyone's grant.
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
    spentBefore: new Date(Date.now() - REFRESH_TOKEN_IDLE_SECONDS * MILLISECONDS_PER_SECOND).toISOString(),
  });
  if (!isFirstUse) {
    if (await isIssuedToken({ env, presented }))
      await revokeGrantWithBoxes({ helpers, directory: env.DIRECTORY, grantId: presented.grantId, ownerId: presented.ownerId });
    return jsonResponse({ body: REUSE_BODY, status: HttpStatus.BadRequest });
  }
  const releaseClaim = (): Promise<void> => releaseRefreshToken({ directory: env.DIRECTORY, tokenHash: presented.tokenHash });
  const response = await serve(request).catch(async (error: unknown) => {
    await releaseClaim();
    throw error;
  });
  if (!response.ok) await releaseClaim();
  return response;
}
