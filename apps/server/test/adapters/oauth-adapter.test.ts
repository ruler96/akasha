import { createExecutionContext } from 'cloudflare:test';
import { HTTP_BAD_REQUEST_STATUS_CODE, HTTP_CREATED_STATUS_CODE } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { oauthServerOf } from '../../src/adapters/oauth-adapter';
import { REGISTER_ROUTE } from '../../src/constants';
import { type RegistrationRejectionOf } from '../../src/types/registration.types';
import { ORIGIN_ADDRESS, RESOURCE_ADDRESS, registrationBody } from '../client';
import { testEnvironment } from './test-worker';

const INJECTED_DESCRIPTION = 'rejected by the injected policy';
const JSON_HEADERS = { 'content-type': 'application/json' };

async function unusedRoute(): Promise<Response> {
  throw new Error('Route unused by the registration test');
}

function registrationServerOf({ registrationRejectionOf }: { registrationRejectionOf: RegistrationRejectionOf }) {
  return oauthServerOf({
    env: testEnvironment,
    resource: RESOURCE_ADDRESS,
    origin: ORIGIN_ADDRESS,
    routes: { resource: unusedRoute, media: unusedRoute, defaultRoute: unusedRoute },
    registrationRejectionOf,
  });
}

function registrationRequest(): Request {
  return new Request(`${ORIGIN_ADDRESS}${REGISTER_ROUTE}`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: registrationBody({ overrides: {} }),
  });
}

describe('oauthServerOf registration rejection', () => {
  it('refuses a registration with the description the injected policy returns, and passes it the client metadata', async () => {
    const seen: unknown[] = [];
    const server = registrationServerOf({
      registrationRejectionOf: ({ clientMetadata }) => {
        seen.push(clientMetadata);
        return INJECTED_DESCRIPTION;
      },
    });
    const response = await server.serve(registrationRequest(), createExecutionContext());
    expect(response.status).toBe(HTTP_BAD_REQUEST_STATUS_CODE);
    expect(await response.json()).toMatchObject({ error: 'invalid_client_metadata', error_description: INJECTED_DESCRIPTION });
    expect(seen).toHaveLength(1);
  });

  it('accepts a registration when the injected policy returns no description', async () => {
    const server = registrationServerOf({ registrationRejectionOf: () => null });
    const response = await server.serve(registrationRequest(), createExecutionContext());
    expect(response.status).toBe(HTTP_CREATED_STATUS_CODE);
  });
});
