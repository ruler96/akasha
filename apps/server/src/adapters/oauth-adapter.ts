import { OAuthErrorKind, OAuthPortError, type OAuthProviderPort } from '@akasha/core';
import {
  AuthorizationError,
  CimdFetchError,
  getOAuthApi,
  OAuthProvider,
  type OAuthHelpers,
  type OAuthProviderOptions,
} from '@cloudflare/workers-oauth-provider';
import { type OAuthServerInput } from '../types/application.types';
import { type OAuthServer } from '../oauth-server-port';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  AUTHORIZE_ROUTE,
  MEDIA_ROUTE,
  REFRESH_TOKEN_IDLE_SECONDS,
  REGISTER_ROUTE,
  RESOURCE_ROUTE,
  TOKEN_ROUTE,
} from '../constants';

function oauthPortErrorOf({ error }: { error: unknown }): unknown {
  if (error instanceof AuthorizationError) {
    return new OAuthPortError({
      kind: OAuthErrorKind.RequestRejected,
      description: error.description,
      redirectTo: error.redirectTo === undefined ? null : error.redirectTo,
    });
  }
  if (error instanceof CimdFetchError) {
    return new OAuthPortError({ kind: OAuthErrorKind.ClientMetadataUnavailable, description: error.detail, redirectTo: null });
  }
  return error;
}

async function translatingErrorsOf<Value>({ run }: { run: () => Promise<Value> }): Promise<Value> {
  try {
    return await run();
  } catch (error) {
    throw oauthPortErrorOf({ error });
  }
}

function oauthProviderPortOf({ helpers }: { helpers: OAuthHelpers }): OAuthProviderPort {
  return {
    parseAuthRequest: ({ request }) => translatingErrorsOf({ run: () => helpers.parseAuthRequest(request) }),
    lookupClient: ({ clientId }) => translatingErrorsOf({ run: () => helpers.lookupClient(clientId) }),
    describeConsent: ({ authRequest }) => translatingErrorsOf({ run: () => helpers.describeConsent(authRequest) }),
    completeAuthorization: ({ authRequest, userId, metadata, scope, props }) =>
      translatingErrorsOf({ run: () => helpers.completeAuthorization({ request: authRequest, userId, metadata, scope, props }) }),
    listUserGrants: ({ userId, limit, cursor }) => translatingErrorsOf({ run: () => helpers.listUserGrants(userId, { limit, cursor }) }),
    revokeGrant: ({ grantId, userId }) => translatingErrorsOf({ run: () => helpers.revokeGrant(grantId, userId) }),
  };
}

export function oauthServerOf({
  env,
  executionContext,
  resource,
  origin,
  routes,
  oversizedRegistrationDescriptionOf,
}: OAuthServerInput & { env: Cloudflare.Env; executionContext: ExecutionContext }): OAuthServer {
  const options: OAuthProviderOptions<Cloudflare.Env> = {
    apiHandlers: {
      [RESOURCE_ROUTE]: {
        fetch(request, env, executionContext) {
          return routes.resource({
            request,
            oauth: oauthProviderPortOf({ helpers: getOAuthApi(options, env) }),
            props: executionContext.props,
          });
        },
      },
      [MEDIA_ROUTE]: {
        fetch(request, env, executionContext) {
          return routes.media({
            request,
            oauth: oauthProviderPortOf({ helpers: getOAuthApi(options, env) }),
            props: executionContext.props,
          });
        },
      },
    },
    defaultHandler: {
      fetch(request, env) {
        return routes.defaultRoute({ request, oauth: oauthProviderPortOf({ helpers: getOAuthApi(options, env) }) });
      },
    },
    authorizeEndpoint: AUTHORIZE_ROUTE,
    tokenEndpoint: TOKEN_ROUTE,
    clientRegistrationEndpoint: REGISTER_ROUTE,
    clientRegistrationCallback: ({ clientMetadata }) => {
      const description = oversizedRegistrationDescriptionOf({ clientMetadata });
      if (description === null) return undefined;
      return { description };
    },
    clientIdMetadataDocumentEnabled: true,
    accessTokenTTL: ACCESS_TOKEN_TTL_SECONDS,
    refreshTokenTTL: REFRESH_TOKEN_IDLE_SECONDS,
    refreshTokenIdleTTL: REFRESH_TOKEN_IDLE_SECONDS,
    resourceMetadata: { resource, authorization_servers: [origin] },
  };
  const application = new OAuthProvider(options);
  return {
    oauth: oauthProviderPortOf({ helpers: getOAuthApi(options, env) }),
    serve: (request) => application.fetch(request, env, executionContext),
  };
}
