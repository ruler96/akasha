import { OAuthProvider, type OAuthProviderOptions } from '@cloudflare/workers-oauth-provider';
import { handleAuthorization } from './authorization';
import { openBrain } from './brain-routing';
import { BrainStore } from './brain-store';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  AUTHORIZE_OPTIONS_ROUTE,
  AUTHORIZE_ROUTE,
  INVITE_ROUTE_PREFIX,
  REFRESH_TOKEN_TTL_SECONDS,
  REGISTER_ROUTE,
  RESOURCE_ROUTE,
  TOKEN_ROUTE,
} from './constants';
import { HttpHeader, HttpStatus } from './enums';
import { handleInvite } from './invites';
import { textResponse } from './responses';

const UNAUTHORIZED_TEXT = 'Unauthorized';
const BEARER_CHALLENGE = 'Bearer';
const NOT_FOUND_TEXT = 'Not found';

async function handleResource({
  request,
  env,
  executionContext,
}: {
  request: Request;
  env: Cloudflare.Env;
  executionContext: ExecutionContext & { props: unknown };
}): Promise<Response> {
  const opened = await openBrain({ env, props: executionContext.props });
  if (opened === null) {
    const refusal = textResponse({ text: UNAUTHORIZED_TEXT, status: HttpStatus.Unauthorized });
    refusal.headers.set(HttpHeader.WwwAuthenticate, BEARER_CHALLENGE);
    return refusal;
  }
  return opened.brain.serveMcp({ request, grant: opened.grant });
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
          return handleResource({ request, env, executionContext });
        },
      },
    },
    defaultHandler: {
      fetch(request, env) {
        const { pathname } = new URL(request.url);
        if (pathname.startsWith(INVITE_ROUTE_PREFIX)) return handleInvite({ request, env });
        if (pathname === AUTHORIZE_ROUTE || pathname === AUTHORIZE_OPTIONS_ROUTE) {
          return handleAuthorization({ request, env, options, resource });
        }
        return Promise.resolve(textResponse({ text: NOT_FOUND_TEXT, status: HttpStatus.NotFound }));
      },
    },
    authorizeEndpoint: AUTHORIZE_ROUTE,
    tokenEndpoint: TOKEN_ROUTE,
    clientRegistrationEndpoint: REGISTER_ROUTE,
    accessTokenTTL: ACCESS_TOKEN_TTL_SECONDS,
    refreshTokenTTL: REFRESH_TOKEN_TTL_SECONDS,
    resourceMetadata: { resource, authorization_servers: [origin] },
  };
  return options;
}

export function createApplication({ resource, origin }: { resource: string; origin: string }): OAuthProvider<Cloudflare.Env> {
  return new OAuthProvider(createAuthorizationOptions({ resource, origin }));
}

export { BrainStore };

export default {
  fetch(request: Request, env: Cloudflare.Env, executionContext: ExecutionContext): Promise<Response> {
    const origin = new URL(env.PUBLIC_ORIGIN).origin;
    return createApplication({ resource: `${origin}${RESOURCE_ROUTE}`, origin }).fetch(request, env, executionContext);
  },
};
