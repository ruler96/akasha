import type { Clock } from '@akasha/core';
import type { OAuthHelpers } from '@cloudflare/workers-oauth-provider';
import { MILLISECONDS_PER_SECOND, REFRESH_TOKEN_IDLE_SECONDS, TOKEN_ROUTE } from './constants';

import { HttpMethod, HttpStatus } from './enums';
import { revokeGrantWithBoxes } from './grants';
import { GrantStoreError, type GrantStore } from './adapters/grant-store';
import { issuedTokenPartsOf } from './issued-token';
import { jsonResponse } from './responses';
import { sha256Hex } from './sha256-hex';
import { instantBefore, instantOf } from './time';
import { directoryOf } from './config';
import { d1ConnectionSelectionStoreOf } from './adapters/d1-connection-selection-store';
import { d1DirectoryStoreOf } from './adapters/d1-directory-store';

const REFRESH_GRANT_TYPE = 'refresh_token';
const GRANT_TYPE_FIELD = 'grant_type';
const REFRESH_TOKEN_FIELD = 'refresh_token';
const REUSE_BODY = { error: 'invalid_grant', error_description: 'Refresh token already used' };
const UNAVAILABLE_BODY = { error: 'temporarily_unavailable', error_description: 'The grant could not be read, try again' };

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
  const parts = issuedTokenPartsOf({ token });
  if (parts === null) return null;
  return { tokenHash: await sha256Hex({ text: token }), ...parts };
}

async function isIssuedToken({ grants, presented }: { grants: GrantStore; presented: PresentedToken }): Promise<boolean> {
  const grant = await grants.refreshTokenIdsOf({ ownerId: presented.ownerId, grantId: presented.grantId });
  if (grant === null) return false;
  return grant.refreshTokenId === presented.tokenHash || grant.previousRefreshTokenId === presented.tokenHash;
}

async function replyToReuse({
  env,
  helpers,
  grants,
  presented,
}: {
  env: Cloudflare.Env;
  helpers: OAuthHelpers;
  grants: GrantStore;
  presented: PresentedToken;
}): Promise<Response> {
  try {
    const isIssued = await isIssuedToken({ grants, presented });
    if (isIssued)
      await revokeGrantWithBoxes({
        helpers,
        selections: d1ConnectionSelectionStoreOf({ directory: directoryOf({ env }) }),
        grantId: presented.grantId,
        ownerId: presented.ownerId,
      });
    return jsonResponse({ body: REUSE_BODY, status: HttpStatus.BadRequest });
  } catch (error) {
    if (!(error instanceof GrantStoreError)) throw error;
    return jsonResponse({ body: UNAVAILABLE_BODY, status: HttpStatus.ServiceUnavailable });
  }
}

// NB ADR 0006: a refresh token is accepted once; presenting it again revokes the grant only when the token is one the grant issued, so a forged token cannot revoke anyone's grant.
export async function serveWithRefreshGuard({
  request,
  env,
  helpers,
  grants,
  serve,
  clock,
}: {
  request: Request;
  env: Cloudflare.Env;
  helpers: OAuthHelpers;
  grants: GrantStore;
  serve: (request: Request) => Promise<Response>;
  clock: Clock;
}): Promise<Response> {
  const presented = await presentedTokenOf({ request });
  if (presented === null) return serve(request);
  const isFirstUse = await d1DirectoryStoreOf({ directory: directoryOf({ env }) }).claimRefreshToken({
    tokenHash: presented.tokenHash,
    grantId: presented.grantId,
    ownerId: presented.ownerId,
    at: instantOf({ clock }),
    spentBefore: instantBefore({ clock, milliseconds: REFRESH_TOKEN_IDLE_SECONDS * MILLISECONDS_PER_SECOND }),
  });
  if (!isFirstUse) return replyToReuse({ env, helpers, grants, presented });
  const releaseClaim = (): Promise<void> =>
    d1DirectoryStoreOf({ directory: directoryOf({ env }) }).releaseRefreshToken({ tokenHash: presented.tokenHash });
  const response = await serve(request).catch(async (error: unknown) => {
    await releaseClaim();
    throw error;
  });
  if (!response.ok) await releaseClaim();
  return response;
}
