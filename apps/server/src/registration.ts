import { z } from 'zod';
import { CLIENT_NAME_MAX_LENGTH, REDIRECT_URIS_MAX_COUNT, REGISTER_ROUTE, TOKEN_ROUTE } from './constants';
import { HttpMethod, HttpStatus } from './enums';
import type { RateLimiter } from '@akasha/core';
import type { ServerLimiters } from './server-ports';
import { isRateLimited } from './request-guards';
import { textResponse } from './responses';

const TOO_MANY_REQUESTS_TEXT = 'Too many requests';
const REGISTRATION_LIMITS_TEXT = `client_name is limited to ${CLIENT_NAME_MAX_LENGTH} characters and redirect_uris to ${REDIRECT_URIS_MAX_COUNT} entries.`;

const registrationMetadataSchema = z.object({
  client_name: z.string().max(CLIENT_NAME_MAX_LENGTH).optional(),
  redirect_uris: z.array(z.unknown()).max(REDIRECT_URIS_MAX_COUNT).optional(),
});

export function oversizedRegistrationDescriptionOf({ clientMetadata }: { clientMetadata: unknown }): string | null {
  if (registrationMetadataSchema.safeParse(clientMetadata).success) return null;
  return REGISTRATION_LIMITS_TEXT;
}

export type RegistrationRejectionOf = typeof oversizedRegistrationDescriptionOf;

function limiterFor({ request, limiters }: { request: Request; limiters: ServerLimiters }): RateLimiter | null {
  if (request.method !== HttpMethod.Post) return null;
  const pathname = new URL(request.url).pathname;
  if (pathname === REGISTER_ROUTE) return limiters.register;
  if (pathname === TOKEN_ROUTE) return limiters.token;
  return null;
}

export async function admitRegistration({ request, limiters }: { request: Request; limiters: ServerLimiters }): Promise<Response | null> {
  const limiter = limiterFor({ request, limiters });
  if (limiter === null) return null;
  if (!(await isRateLimited({ limiter, request }))) return null;
  return textResponse({ text: TOO_MANY_REQUESTS_TEXT, status: HttpStatus.TooManyRequests });
}
