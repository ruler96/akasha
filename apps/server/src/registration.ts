import type { ClientRegistrationCallbackOptions, ClientRegistrationCallbackResult } from '@cloudflare/workers-oauth-provider';
import { z } from 'zod';
import { CLIENT_NAME_MAX_LENGTH, REDIRECT_URIS_MAX_COUNT, REGISTER_ROUTE } from './constants';
import { HttpMethod, HttpStatus } from './enums';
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

export async function admitRegistration({ request, env }: { request: Request; env: Cloudflare.Env }): Promise<Response | null> {
  const isRegistration = request.method === HttpMethod.Post && new URL(request.url).pathname === REGISTER_ROUTE;
  if (!isRegistration) return null;
  if (!(await isRateLimited({ limiter: env.REGISTER_LIMITER, request }))) return null;
  return textResponse({ text: TOO_MANY_REQUESTS_TEXT, status: HttpStatus.TooManyRequests });
}
