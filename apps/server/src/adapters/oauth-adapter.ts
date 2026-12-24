import { systemClock, type Clock, type Random, type TimingSafeComparer } from '@akasha/core';
import { getOAuthApi, OAuthProvider, type OAuthProviderOptions } from '@cloudflare/workers-oauth-provider';
import { handleAuthorization } from '../authorization';
import { openBrain, type OpenBrain } from '../brain-routing';
import { publicOriginOf } from '../config';
import { handleConnectionApproval } from '../connection-approval';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  APPROVAL_ROUTE_PREFIX,
  AUTHORIZE_OPTIONS_ROUTE,
  AUTHORIZE_ROUTE,
  INVITE_ROUTE_PREFIX,
  MEDIA_ROUTE,
  MCP_BODY_MAX_BYTES,
  BRAIN_RECOVERY_ROUTE,
  OPERATOR_ROUTE,
  REFRESH_TOKEN_IDLE_SECONDS,
  REGISTER_ROUTE,
  REQUEST_BODY_MAX_BYTES,
  RESOURCE_ROUTE,
  TOKEN_ROUTE,
} from '../constants';
import { HttpHeader, HttpMethod, HttpStatus } from '../enums';
import { bearerTokenOf } from '../issued-token';
import { handleInvite } from '../invites';
import { handleOwnerDeletionOperator } from '../operator-route';
import { handleBrainRecoveryOperator } from '../brain-recovery-route';
import { d1BrainRecoveryEventsOf } from './d1-brain-recovery-events';
import { brainStubOf } from '../brain-routing';
import { serveMedia } from '../media';
import type { ServerStores } from '../server-stores';
import { serverStoresOf } from './server-stores';
import { kvGrantStore } from './grant-store';
import { serveWithRefreshGuard } from '../refresh-reuse';
import { admitRegistration, refuseOversizedRegistration } from '../registration';
import { boundedRequestOf } from '../request-body';
import { bindingLimiterOf } from '../rate-limiter';
import { isOwnerRateLimited } from '../request-guards';
import { textResponse } from '../responses';

const UNAUTHORIZED_TEXT = 'Unauthorized';
const BEARER_CHALLENGE = 'Bearer';
const NOT_FOUND_TEXT = 'Not found';
const TOO_MANY_REQUESTS_TEXT = 'Too many requests';
const MCP_RATE_LIMIT_WINDOW_SECONDS = 60;
const PAYLOAD_TOO_LARGE_TEXT = 'Payload too large';

async function admittedOwner({
  request,
  env,
  stores,
  executionContext,
  options,
  clock,
  random,
}: {
  request: Request;
  env: Cloudflare.Env;
  stores: ServerStores;
  executionContext: ExecutionContext & { props: unknown };
  options: OAuthProviderOptions<Cloudflare.Env>;
  clock: Clock;
  random: Random;
}): Promise<OpenBrain | Response> {
  const opened = await openBrain({
    env,
    stores,
    props: executionContext.props,
    token: bearerTokenOf({ request }),
    helpers: getOAuthApi(options, env),
    clock,
    random,
  });
  if (opened === null) {
    const refusal = textResponse({ text: UNAUTHORIZED_TEXT, status: HttpStatus.Unauthorized });
    refusal.headers.set(HttpHeader.WwwAuthenticate, BEARER_CHALLENGE);
    return refusal;
  }
  if (await isOwnerRateLimited({ limiter: bindingLimiterOf({ binding: env.MCP_LIMITER }), ownerId: opened.ownerId })) {
    const refusal = textResponse({ text: TOO_MANY_REQUESTS_TEXT, status: HttpStatus.TooManyRequests });
    refusal.headers.set(HttpHeader.RetryAfter, String(MCP_RATE_LIMIT_WINDOW_SECONDS));
    return refusal;
  }
  return opened;
}

async function handleResource({
  request,
  env,
  executionContext,
  options,
  clock,
  random,
}: {
  request: Request;
  env: Cloudflare.Env;
  executionContext: ExecutionContext & { props: unknown };
  options: OAuthProviderOptions<Cloudflare.Env>;
  clock: Clock;
  random: Random;
}): Promise<Response> {
  const stores = serverStoresOf({ env });
  const opened = await admittedOwner({ request, env, stores, executionContext, options, clock, random });
  if (opened instanceof Response) return opened;
  const bounded = await boundedRequestOf({ request, maxBytes: MCP_BODY_MAX_BYTES });
  if (bounded === null) return textResponse({ text: PAYLOAD_TOO_LARGE_TEXT, status: HttpStatus.PayloadTooLarge });
  return opened.brain.serveMcp({
    request: bounded,
    grant: opened.grant,
    account: opened.account,
    connection: opened.connection,
    ownerId: opened.ownerId,
    userLocale: opened.userLocale,
    edgeCeiling: opened.edgeCeiling,
    relationshipReview: opened.relationshipReview,
    ignoredChunkKinds: opened.ignoredChunkKinds,
  });
}

async function handleMedia({
  request,
  env,
  executionContext,
  options,
  clock,
  random,
}: {
  request: Request;
  env: Cloudflare.Env;
  executionContext: ExecutionContext & { props: unknown };
  options: OAuthProviderOptions<Cloudflare.Env>;
  clock: Clock;
  random: Random;
}): Promise<Response> {
  const stores = serverStoresOf({ env });
  const opened = await admittedOwner({ request, env, stores, executionContext, options, clock, random });
  if (opened instanceof Response) return opened;
  return serveMedia({ request, stores, opened });
}

async function serveAsGet({ request, serve }: { request: Request; serve: (request: Request) => Promise<Response> }): Promise<Response> {
  if (request.method !== HttpMethod.Head) return serve(request);
  const served = await serve(new Request(request, { method: HttpMethod.Get }));
  return new Response(null, { status: served.status, headers: served.headers });
}

export function createAuthorizationOptions({
  resource,
  origin,
  random,
  timingSafeComparer,
}: {
  resource: string;
  origin: string;
  random: Random;
  timingSafeComparer: TimingSafeComparer;
}): OAuthProviderOptions<Cloudflare.Env> {
  const options: OAuthProviderOptions<Cloudflare.Env> = {
    apiHandlers: {
      [RESOURCE_ROUTE]: {
        fetch(request, env, executionContext) {
          return handleResource({ request, env, executionContext, options, clock: systemClock, random });
        },
      },
      [MEDIA_ROUTE]: {
        fetch(request, env, executionContext) {
          return handleMedia({ request, env, executionContext, options, clock: systemClock, random });
        },
      },
    },
    defaultHandler: {
      fetch(request, env) {
        const stores = serverStoresOf({ env });
        return serveAsGet({
          request,
          serve(servedRequest) {
            const { pathname } = new URL(servedRequest.url);
            if (pathname.startsWith(INVITE_ROUTE_PREFIX))
              return handleInvite({ request: servedRequest, env, stores, clock: systemClock, random });
            if (pathname === OPERATOR_ROUTE)
              return handleOwnerDeletionOperator({ request: servedRequest, env, stores, clock: systemClock, timingSafeComparer });
            if (pathname === BRAIN_RECOVERY_ROUTE)
              return handleBrainRecoveryOperator({
                request: servedRequest,
                env,
                clock: systemClock,
                timingSafeComparer,
                brain: (ownerId) => brainStubOf({ env, ownerId }),
                events: d1BrainRecoveryEventsOf({ directory: env.DIRECTORY }),
              });
            if (pathname.startsWith(APPROVAL_ROUTE_PREFIX)) {
              return handleConnectionApproval({
                request: servedRequest,
                env,
                stores,
                helpers: getOAuthApi(options, env),
                clock: systemClock,
                random,
              });
            }
            if (pathname === AUTHORIZE_ROUTE || pathname === AUTHORIZE_OPTIONS_ROUTE) {
              return handleAuthorization({ request: servedRequest, env, stores, options, resource, clock: systemClock, random });
            }
            return Promise.resolve(textResponse({ text: NOT_FOUND_TEXT, status: HttpStatus.NotFound }));
          },
        });
      },
    },
    authorizeEndpoint: AUTHORIZE_ROUTE,
    tokenEndpoint: TOKEN_ROUTE,
    clientRegistrationEndpoint: REGISTER_ROUTE,
    clientRegistrationCallback: refuseOversizedRegistration,
    clientIdMetadataDocumentEnabled: true,
    accessTokenTTL: ACCESS_TOKEN_TTL_SECONDS,
    refreshTokenTTL: REFRESH_TOKEN_IDLE_SECONDS,
    refreshTokenIdleTTL: REFRESH_TOKEN_IDLE_SECONDS,
    resourceMetadata: { resource, authorization_servers: [origin] },
  };
  return options;
}

export function createApplication({
  resource,
  origin,
  random,
  timingSafeComparer,
}: {
  resource: string;
  origin: string;
  random: Random;
  timingSafeComparer: TimingSafeComparer;
}): OAuthProvider<Cloudflare.Env> {
  return new OAuthProvider(createAuthorizationOptions({ resource, origin, random, timingSafeComparer }));
}

function isStreamedRoute({ pathname }: { pathname: string }): boolean {
  return pathname === RESOURCE_ROUTE || pathname === MEDIA_ROUTE || pathname.startsWith(`${MEDIA_ROUTE}/`);
}

function publicRequestOf({ request }: { request: Request }): Promise<Request | null> {
  if (isStreamedRoute({ pathname: new URL(request.url).pathname })) return Promise.resolve(request);
  return boundedRequestOf({ request, maxBytes: REQUEST_BODY_MAX_BYTES });
}

export async function serveRequest({
  request,
  env,
  executionContext,
  random,
  timingSafeComparer,
}: {
  request: Request;
  env: Cloudflare.Env;
  executionContext: ExecutionContext;
  random: Random;
  timingSafeComparer: TimingSafeComparer;
}): Promise<Response> {
  const rejection = await admitRegistration({ request, env });
  if (rejection !== null) return rejection;
  const bounded = await publicRequestOf({ request });
  if (bounded === null) return textResponse({ text: PAYLOAD_TOO_LARGE_TEXT, status: HttpStatus.PayloadTooLarge });
  const origin = new URL(publicOriginOf({ env })).origin;
  const options = createAuthorizationOptions({ resource: `${origin}${RESOURCE_ROUTE}`, origin, random, timingSafeComparer });
  const application = new OAuthProvider(options);
  return serveWithRefreshGuard({
    request: bounded,
    stores: serverStoresOf({ env }),
    helpers: getOAuthApi(options, env),
    grants: kvGrantStore({ namespace: env.OAUTH_KV }),
    serve: (guarded) => application.fetch(guarded, env, executionContext),
    clock: systemClock,
  });
}
