import type { ClientRegistrationCallbackOptions, ClientRegistrationCallbackResult } from '@cloudflare/workers-oauth-provider';
import { z } from 'zod';
import { CLIENT_NAME_MAX_LENGTH, REDIRECT_URIS_MAX_COUNT, REGISTER_ROUTE, TOKEN_ROUTE } from './constants';
import { HttpMethod, HttpStatus } from './enums';
import { BindingName, optionalBindingOf } from './configuration';
import { bindingLimiterOf, type RateLimiter } from './rate-limiter';
import { isRateLimited } from './request-guards';
import { textResponse } from './responses';

const TOO_MANY_REQUESTS_TEXT = 'Too many requests';
const REGISTRATION_LIMITS_TEXT = `client_name is limited to ${CLIENT_NAME_MAX_LENGTH} characters and redirect_uris to ${REDIRECT_URIS_MAX_COUNT} entries.`;

const registrationMetadataSchema = z.object({
  client_name: z.string().max(CLIENT_NAME_MAX_LENGTH).optional(),
  redirect_uris: z.array(z.unknown()).max(REDIRECT_URIS_MAX_COUNT).optional(),
});

export function refuseOversizedRegistration({
  clientMetadata,
}: Pick<ClientRegistrationCallbackOptions, 'clientMetadata'>): ClientRegistrationCallbackResult | undefined {
  if (registrationMetadataSchema.safeParse(clientMetadata).success) return undefined;
  return { description: REGISTRATION_LIMITS_TEXT };
}

function limiterFor({ request, env }: { request: Request; env: Cloudflare.Env }): RateLimiter | null {
  if (request.method !== HttpMethod.Post) return null;
  const pathname = new URL(request.url).pathname;
  if (pathname === REGISTER_ROUTE) return bindingLimiterOf({ binding: optionalBindingOf({ env, name: BindingName.RegisterLimiter }) });
  if (pathname === TOKEN_ROUTE) return bindingLimiterOf({ binding: optionalBindingOf({ env, name: BindingName.TokenLimiter }) });
  return null;
}

export async function admitRegistration({ request, env }: { request: Request; env: Cloudflare.Env }): Promise<Response | null> {
  const limiter = limiterFor({ request, env });
  if (limiter === null) return null;
  if (!(await isRateLimited({ limiter, request }))) return null;
  return textResponse({ text: TOO_MANY_REQUESTS_TEXT, status: HttpStatus.TooManyRequests });
}
