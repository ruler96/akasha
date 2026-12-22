import {
  paidCallRecorderOf,
  systemClock,
  systemRandom,
  withSpendCap,
  type IntakeDuplicates,
  type Pause,
  type SpendLedger,
  type Verifier,
} from '@akasha/core';
import { sqlIntakeDuplicates, sqlSpendLedger } from '@akasha/store-sqlite';
import type { MediaPreparationPort } from './media-preparation-port';
import { typeSafeJevVerifier } from './typesafe-jev-verifier-adapter';
import { containerPreparationPort } from './media-preparation-adapter';
import { systemPause } from './pause-adapter';
import { verifierKeyOf } from './verifier-key';
import { typeSafeTransportOf, type JevTransport, JEV_SPEND_PROVIDER } from '@akasha/jev-client';
import { getOAuthApi, OAuthProvider, type OAuthProviderOptions } from '@cloudflare/workers-oauth-provider';
import { handleAuthorization } from './authorization';
import { openBrain, preparationStubOf, type OpenBrain } from './brain-routing';
import { ConfigKey, publicOriginOf, requiredConfigOf, spendCapUsdOf } from './config';
import { DirectoryUnavailableError } from './directory';
import { BrainStore as CoreBrainStore } from './brain-store';
import { createDurableDatabase } from './durable-sql-database';
import { handleConnectionApproval } from './connection-approval';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  APPROVAL_ROUTE_PREFIX,
  AUTHORIZE_OPTIONS_ROUTE,
  AUTHORIZE_ROUTE,
  INVITE_ROUTE_PREFIX,
  MEDIA_ROUTE,
  MCP_BODY_MAX_BYTES,
  OPERATOR_ROUTE,
  REFRESH_TOKEN_IDLE_SECONDS,
  REGISTER_ROUTE,
  REQUEST_BODY_MAX_BYTES,
  RESOURCE_ROUTE,
  TOKEN_ROUTE,
} from './constants';
import { HttpHeader, HttpMethod, HttpStatus } from './enums';
import { bearerTokenOf } from './issued-token';
import { handleInvite } from './invites';
import { handleOwnerDeletionOperator } from './operator-route';
import { serveMedia } from './media';
import { MediaPreparationDurableContainer } from './media-preparation-container';
import { kvGrantStore } from './grant-store';
import { serveWithRefreshGuard } from './refresh-reuse';
import { admitRegistration, refuseOversizedRegistration } from './registration';
import { boundedRequestOf } from './request-body';
import { bindingLimiterOf, RateLimiterUnavailableError } from './rate-limiter';
import { isOwnerRateLimited } from './request-guards';
import { textResponse, withHardenedHeaders } from './responses';

const UNAUTHORIZED_TEXT = 'Unauthorized';
const BEARER_CHALLENGE = 'Bearer';
const NOT_FOUND_TEXT = 'Not found';
const DIRECTORY_UNAVAILABLE_TEXT = 'Service is temporarily unavailable';
const TOO_MANY_REQUESTS_TEXT = 'Too many requests';
const PAYLOAD_TOO_LARGE_TEXT = 'Payload too large';

async function admittedOwner({
  request,
  env,
  executionContext,
  options,
}: {
  request: Request;
  env: Cloudflare.Env;
  executionContext: ExecutionContext & { props: unknown };
  options: OAuthProviderOptions<Cloudflare.Env>;
}): Promise<OpenBrain | Response> {
  const opened = await openBrain({
    env,
    props: executionContext.props,
    token: bearerTokenOf({ request }),
    helpers: getOAuthApi(options, env),
  });
  if (opened === null) {
    const refusal = textResponse({ text: UNAUTHORIZED_TEXT, status: HttpStatus.Unauthorized });
    refusal.headers.set(HttpHeader.WwwAuthenticate, BEARER_CHALLENGE);
    return refusal;
  }
  if (await isOwnerRateLimited({ limiter: bindingLimiterOf({ binding: env.MCP_LIMITER }), ownerId: opened.ownerId })) {
    return textResponse({ text: TOO_MANY_REQUESTS_TEXT, status: HttpStatus.TooManyRequests });
  }
  return opened;
}

async function handleResource({
  request,
  env,
  executionContext,
  options,
}: {
  request: Request;
  env: Cloudflare.Env;
  executionContext: ExecutionContext & { props: unknown };
  options: OAuthProviderOptions<Cloudflare.Env>;
}): Promise<Response> {
  const opened = await admittedOwner({ request, env, executionContext, options });
  if (opened instanceof Response) return opened;
  const bounded = await boundedRequestOf({ request, maxBytes: MCP_BODY_MAX_BYTES });
  if (bounded === null) return textResponse({ text: PAYLOAD_TOO_LARGE_TEXT, status: HttpStatus.PayloadTooLarge });
  return opened.brain.serveMcp({
    request: bounded,
    grant: opened.grant,
    account: opened.account,
    connection: opened.connection,
    ownerId: opened.ownerId,
  });
}

async function handleMedia({
  request,
  env,
  executionContext,
  options,
}: {
  request: Request;
  env: Cloudflare.Env;
  executionContext: ExecutionContext & { props: unknown };
  options: OAuthProviderOptions<Cloudflare.Env>;
}): Promise<Response> {
  const opened = await admittedOwner({ request, env, executionContext, options });
  if (opened instanceof Response) return opened;
  return serveMedia({ request, env, opened });
}

async function serveAsGet({ request, serve }: { request: Request; serve: (request: Request) => Promise<Response> }): Promise<Response> {
  if (request.method !== HttpMethod.Head) return serve(request);
  const served = await serve(new Request(request, { method: HttpMethod.Get }));
  return new Response(null, { status: served.status, headers: served.headers });
}

function isStreamedRoute({ pathname }: { pathname: string }): boolean {
  return pathname === RESOURCE_ROUTE || pathname === MEDIA_ROUTE || pathname.startsWith(`${MEDIA_ROUTE}/`);
}

function publicRequestOf({ request }: { request: Request }): Promise<Request | null> {
  if (isStreamedRoute({ pathname: new URL(request.url).pathname })) return Promise.resolve(request);
  return boundedRequestOf({ request, maxBytes: REQUEST_BODY_MAX_BYTES });
}

export function createAuthorizationOptions({
  resource,
  origin,
}: {
  resource: string;
  origin: string;
}): OAuthProviderOptions<Cloudflare.Env> {
  const options: OAuthProviderOptions<Cloudflare.Env> = {
    apiHandlers: {
      [RESOURCE_ROUTE]: {
        fetch(request, env, executionContext) {
          return handleResource({ request, env, executionContext, options });
        },
      },
      [MEDIA_ROUTE]: {
        fetch(request, env, executionContext) {
          return handleMedia({ request, env, executionContext, options });
        },
      },
    },
    defaultHandler: {
      fetch(request, env) {
        return serveAsGet({
          request,
          serve(servedRequest) {
            const { pathname } = new URL(servedRequest.url);
            if (pathname.startsWith(INVITE_ROUTE_PREFIX))
              return handleInvite({ request: servedRequest, env, clock: systemClock, random: systemRandom });
            if (pathname === OPERATOR_ROUTE) return handleOwnerDeletionOperator({ request: servedRequest, env });
            if (pathname.startsWith(APPROVAL_ROUTE_PREFIX)) {
              return handleConnectionApproval({ request: servedRequest, env, helpers: getOAuthApi(options, env), clock: systemClock });
            }
            if (pathname === AUTHORIZE_ROUTE || pathname === AUTHORIZE_OPTIONS_ROUTE) {
              return handleAuthorization({ request: servedRequest, env, options, resource, clock: systemClock });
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

export function createApplication({ resource, origin }: { resource: string; origin: string }): OAuthProvider<Cloudflare.Env> {
  return new OAuthProvider(createAuthorizationOptions({ resource, origin }));
}

export class BrainStore extends CoreBrainStore {
  protected ownerSpendLedger(): SpendLedger {
    return sqlSpendLedger({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected intakeDuplicates(): IntakeDuplicates {
    return sqlIntakeDuplicates({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected preparationPort(): MediaPreparationPort | null {
    const namespace = this.env.MEDIA_PREPARER;
    if (namespace === undefined) return null;
    return containerPreparationPort({ stubOf: ({ instance }) => preparationStubOf({ namespace, instance }) });
  }

  protected pause(): Pause {
    return systemPause;
  }

  protected ownerJevVerifier(): Verifier {
    const ledger = this.ownerSpendLedger();
    return withSpendCap({
      verifier: typeSafeJevVerifier({
        key: verifierKeyOf({ value: this.env.TYPESAFE_API_KEY }),
        transportOf: () => this.jevTransport(),
        pause: systemPause,
        recordPaidCall: paidCallRecorderOf({ ledger, provider: JEV_SPEND_PROVIDER, clock: systemClock }),
      }),
      spend: {
        ledger,
        provider: JEV_SPEND_PROVIDER,
        capUsd: spendCapUsdOf({ key: ConfigKey.JevDailySpendCapUsd, value: this.env.JEV_DAILY_SPEND_CAP_USD }),
        clock: systemClock,
      },
    });
  }

  private jevTransport(): JevTransport {
    return typeSafeTransportOf({ url: requiredConfigOf({ key: ConfigKey.JevSystemOneUrl, value: this.env.JEV_SYSTEM_ONE_URL }) });
  }
}

export { MediaPreparationDurableContainer };

async function serveRequest({
  request,
  env,
  executionContext,
}: {
  request: Request;
  env: Cloudflare.Env;
  executionContext: ExecutionContext;
}): Promise<Response> {
  const rejection = await admitRegistration({ request, env });
  if (rejection !== null) return rejection;
  const bounded = await publicRequestOf({ request });
  if (bounded === null) return textResponse({ text: PAYLOAD_TOO_LARGE_TEXT, status: HttpStatus.PayloadTooLarge });
  const origin = new URL(publicOriginOf({ env })).origin;
  const options = createAuthorizationOptions({ resource: `${origin}${RESOURCE_ROUTE}`, origin });
  const application = new OAuthProvider(options);
  return serveWithRefreshGuard({
    request: bounded,
    env,
    helpers: getOAuthApi(options, env),
    grants: kvGrantStore({ namespace: env.OAUTH_KV }),
    serve: (guarded) => application.fetch(guarded, env, executionContext),
    clock: systemClock,
  });
}

export default {
  async fetch(request: Request, env: Cloudflare.Env, executionContext: ExecutionContext): Promise<Response> {
    const response = await serveRequest({ request, env, executionContext }).catch((error: unknown) => {
      if (error instanceof DirectoryUnavailableError)
        return textResponse({ text: DIRECTORY_UNAVAILABLE_TEXT, status: HttpStatus.ServiceUnavailable });
      if (error instanceof RateLimiterUnavailableError)
        return textResponse({ text: DIRECTORY_UNAVAILABLE_TEXT, status: HttpStatus.ServiceUnavailable });
      throw error;
    });
    return withHardenedHeaders({ response });
  },
};
