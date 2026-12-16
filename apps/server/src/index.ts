import { OAuthProvider, type OAuthProviderOptions } from '@cloudflare/workers-oauth-provider';
import { createMcpHandler } from 'agents/mcp/server';
import { handleAuthorization, propsSchema } from './authorization';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  AUTHORIZE_ROUTE,
  REFRESH_TOKEN_TTL_SECONDS,
  REGISTER_ROUTE,
  RESOURCE_ROUTE,
  TOKEN_ROUTE,
} from './constants';
import { createD1Database } from './d1-database';
import { jevLanguageOf } from './jev-language';
import { createToolsServer } from './server';

function handleResource({
  request,
  env,
  executionContext,
}: {
  request: Request;
  env: Cloudflare.Env;
  executionContext: ExecutionContext & { props: unknown };
}): Promise<Response> {
  const props = propsSchema.parse(executionContext.props);
  const handler = createMcpHandler(
    () =>
      createToolsServer({
        context: {
          role: props.role,
          clientId: props.clientId,
          database: createD1Database({ database: env.DATABASE }),
          typesafeKey: env.TYPESAFE_API_KEY,
          jevLanguage: jevLanguageOf({ value: env.JEV_LANGUAGE }),
        },
      }),
    { route: RESOURCE_ROUTE },
  );
  return handler(request, env, executionContext);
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
        return handleAuthorization({ request, env, options, resource });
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

export default {
  fetch(request: Request, env: Cloudflare.Env, executionContext: ExecutionContext): Promise<Response> {
    return createApplication({ resource: env.RESOURCE_URL, origin: env.ISSUER_ORIGIN }).fetch(request, env, executionContext);
  },
};
