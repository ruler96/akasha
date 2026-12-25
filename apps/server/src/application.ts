import { type Clock, type OAuthProviderPort, type Random, type TimingSafeComparer } from '@akasha/core';
import { handleAuthorization } from './authorization';
import { openBrain, type OpenBrain } from './brain-routing';
import { handleConnectionApproval } from './connection-approval';
import {
  APPROVAL_ROUTE_PREFIX,
  AUTHORIZE_OPTIONS_ROUTE,
  AUTHORIZE_ROUTE,
  BRAIN_RECOVERY_ROUTE,
  INVITE_ROUTE_PREFIX,
  MCP_BODY_MAX_BYTES,
  MEDIA_ROUTE,
  OPERATOR_ROUTE,
  REQUEST_BODY_MAX_BYTES,
  RESOURCE_ROUTE,
} from './constants';
import { HttpHeader, HttpMethod, HttpStatus } from './enums';
import { bearerTokenOf } from './issued-token';
import { handleInvite } from './invites';
import { handleOwnerDeletionOperator } from './operator-route';
import { handleBrainRecoveryOperator } from './brain-recovery-route';
import { serveMedia } from './media';
import { serveWithRefreshGuard } from './refresh-reuse';
import { admitRegistration, oversizedRegistrationDescriptionOf, type RegistrationRejectionOf } from './registration';
import { boundedRequestOf } from './request-body';
import { isOwnerRateLimited } from './request-guards';
import { textResponse } from './responses';
import type { ServerPorts } from './server-ports';

const UNAUTHORIZED_TEXT = 'Unauthorized';
const BEARER_CHALLENGE = 'Bearer';
const NOT_FOUND_TEXT = 'Not found';
const TOO_MANY_REQUESTS_TEXT = 'Too many requests';
const MCP_RATE_LIMIT_WINDOW_SECONDS = 60;
const PAYLOAD_TOO_LARGE_TEXT = 'Payload too large';

type OAuthRouteInput = { request: Request; oauth: OAuthProviderPort; props: unknown };

type OAuthRoutes = {
  resource: (input: OAuthRouteInput) => Promise<Response>;
  media: (input: OAuthRouteInput) => Promise<Response>;
  defaultRoute: (input: { request: Request; oauth: OAuthProviderPort }) => Promise<Response>;
};

export type OAuthServerInput = {
  resource: string;
  origin: string;
  routes: OAuthRoutes;
  registrationRejectionOf: RegistrationRejectionOf;
};

export type OAuthServer = {
  oauth: OAuthProviderPort;
  serve: (request: Request, executionContext: ExecutionContext) => Promise<Response>;
};

type RouteContext = { ports: ServerPorts; clock: Clock; random: Random; timingSafeComparer: TimingSafeComparer };

async function admittedOwner({
  request,
  ports,
  oauth,
  props,
  clock,
  random,
}: { request: Request; oauth: OAuthProviderPort; props: unknown } & Omit<RouteContext, 'timingSafeComparer'>): Promise<
  OpenBrain | Response
> {
  const opened = await openBrain({
    publicOrigin: ports.publicOrigin,
    brainOf: ports.brainOf,
    stores: ports.stores,
    props,
    token: bearerTokenOf({ request }),
    oauth,
    clock,
    random,
  });
  if (opened === null) {
    const refusal = textResponse({ text: UNAUTHORIZED_TEXT, status: HttpStatus.Unauthorized });
    refusal.headers.set(HttpHeader.WwwAuthenticate, BEARER_CHALLENGE);
    return refusal;
  }
  if (await isOwnerRateLimited({ limiter: ports.limiters.mcp, ownerId: opened.ownerId })) {
    const refusal = textResponse({ text: TOO_MANY_REQUESTS_TEXT, status: HttpStatus.TooManyRequests });
    refusal.headers.set(HttpHeader.RetryAfter, String(MCP_RATE_LIMIT_WINDOW_SECONDS));
    return refusal;
  }
  return opened;
}

async function handleResource({ request, oauth, props, ...context }: OAuthRouteInput & RouteContext): Promise<Response> {
  const opened = await admittedOwner({ request, oauth, props, ...context });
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

async function handleMedia({ request, oauth, props, ports, ...context }: OAuthRouteInput & RouteContext): Promise<Response> {
  const opened = await admittedOwner({ request, oauth, props, ports, ...context });
  if (opened instanceof Response) return opened;
  return serveMedia({ request, stores: ports.stores, opened });
}

async function serveAsGet({ request, serve }: { request: Request; serve: (request: Request) => Promise<Response> }): Promise<Response> {
  if (request.method !== HttpMethod.Head) return serve(request);
  const served = await serve(new Request(request, { method: HttpMethod.Get }));
  return new Response(null, { status: served.status, headers: served.headers });
}

async function dispatchDefaultRoute({
  request,
  oauth,
  ports,
  clock,
  random,
  timingSafeComparer,
  resource,
}: { request: Request; oauth: OAuthProviderPort; resource: string } & RouteContext): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (pathname.startsWith(INVITE_ROUTE_PREFIX)) return handleInvite({ request, ports, clock, random });
  if (pathname === OPERATOR_ROUTE) return handleOwnerDeletionOperator({ request, ports, clock, timingSafeComparer });
  if (pathname === BRAIN_RECOVERY_ROUTE) return handleBrainRecoveryOperator({ request, ports, clock, timingSafeComparer });
  if (pathname.startsWith(APPROVAL_ROUTE_PREFIX)) return handleConnectionApproval({ request, ports, oauth, clock, random });
  if (pathname === AUTHORIZE_ROUTE || pathname === AUTHORIZE_OPTIONS_ROUTE)
    return handleAuthorization({ request, ports, oauth, resource, clock, random });
  return textResponse({ text: NOT_FOUND_TEXT, status: HttpStatus.NotFound });
}

function routesOf({ ports, clock, random, timingSafeComparer, resource }: RouteContext & { resource: string }): OAuthRoutes {
  const context = { ports, clock, random, timingSafeComparer };
  return {
    resource: (input) => handleResource({ ...input, ...context }),
    media: (input) => handleMedia({ ...input, ...context }),
    defaultRoute: ({ request, oauth }) =>
      serveAsGet({
        request,
        serve: (servedRequest) => dispatchDefaultRoute({ request: servedRequest, oauth, resource, ...context }),
      }),
  };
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
  ports,
  executionContext,
  clock,
  random,
  timingSafeComparer,
  oauthServerOf,
}: {
  request: Request;
  ports: ServerPorts;
  executionContext: ExecutionContext;
  clock: Clock;
  random: Random;
  timingSafeComparer: TimingSafeComparer;
  oauthServerOf: (input: OAuthServerInput) => OAuthServer;
}): Promise<Response> {
  const rejection = await admitRegistration({ request, limiters: ports.limiters });
  if (rejection !== null) return rejection;
  const bounded = await publicRequestOf({ request });
  if (bounded === null) return textResponse({ text: PAYLOAD_TOO_LARGE_TEXT, status: HttpStatus.PayloadTooLarge });
  const origin = new URL(ports.publicOrigin).origin;
  const resource = `${origin}${RESOURCE_ROUTE}`;
  const server = oauthServerOf({
    resource,
    origin,
    routes: routesOf({ ports, clock, random, timingSafeComparer, resource }),
    registrationRejectionOf: oversizedRegistrationDescriptionOf,
  });
  return serveWithRefreshGuard({
    request: bounded,
    stores: ports.stores,
    oauth: server.oauth,
    grants: ports.grants,
    serve: (guarded) => server.serve(guarded, executionContext),
    clock,
  });
}
