import { describe, expect, it } from 'vitest';
import { HTTP_BAD_REQUEST_STATUS_CODE, HTTP_CREATED_STATUS_CODE, HTTP_TOO_MANY_REQUESTS_STATUS_CODE } from '@akasha/core';
import { CLIENT_NAME_MAX_LENGTH, REDIRECT_URIS_MAX_COUNT } from '../src/constants';
import { CALLBACK_ADDRESS, nextClientAddress, postRegistration, postTokenForm } from './client';

const RATE_LIMIT_ATTEMPTS = 40;
const TOKEN_RATE_LIMIT_ATTEMPTS = 140;

describe('dynamic client registration limits', () => {
  it('limits the registrations of one address and leaves other addresses alone', async () => {
    const address = nextClientAddress();
    const statuses = await Promise.all(
      Array.from({ length: RATE_LIMIT_ATTEMPTS }, async () => (await postRegistration({ address })).status),
    );
    expect(statuses).toContain(HTTP_CREATED_STATUS_CODE);
    expect(statuses).toContain(HTTP_TOO_MANY_REQUESTS_STATUS_CODE);
    expect((await postRegistration({ address: nextClientAddress() })).status).toBe(HTTP_CREATED_STATUS_CODE);
  });

  it('refuses a registration without a client address', async () => {
    const response = await postRegistration({ address: null });
    expect(response.status).toBe(HTTP_TOO_MANY_REQUESTS_STATUS_CODE);
  });

  it('accepts a client name at the limit and refuses one beyond it', async () => {
    const accepted = await postRegistration({ overrides: { client_name: 'n'.repeat(CLIENT_NAME_MAX_LENGTH) } });
    const refused = await postRegistration({ overrides: { client_name: 'n'.repeat(CLIENT_NAME_MAX_LENGTH + 1) } });
    expect(accepted.status).toBe(HTTP_CREATED_STATUS_CODE);
    expect(refused.status).toBe(HTTP_BAD_REQUEST_STATUS_CODE);
    expect(await refused.json()).toMatchObject({ error: 'invalid_client_metadata' });
  });

  it('accepts redirect uris at the limit and refuses more', async () => {
    const uris = (count: number): string[] => Array.from({ length: count }, (_, index) => `${CALLBACK_ADDRESS}/${index}`);
    const accepted = await postRegistration({ overrides: { redirect_uris: uris(REDIRECT_URIS_MAX_COUNT) } });
    const refused = await postRegistration({ overrides: { redirect_uris: uris(REDIRECT_URIS_MAX_COUNT + 1) } });
    expect(accepted.status).toBe(HTTP_CREATED_STATUS_CODE);
    expect(refused.status).toBe(HTTP_BAD_REQUEST_STATUS_CODE);
  });
});

describe('token endpoint limits', () => {
  const bogusRefresh = { grant_type: 'refresh_token', refresh_token: 'owner:grant:forged', client_id: 'nobody' };

  it('limits the token requests of one address and leaves other addresses alone', async () => {
    const address = nextClientAddress();
    const statuses = await Promise.all(
      Array.from({ length: TOKEN_RATE_LIMIT_ATTEMPTS }, async () => (await postTokenForm({ address, form: bogusRefresh })).status),
    );
    expect(statuses).toContain(HTTP_TOO_MANY_REQUESTS_STATUS_CODE);
    expect((await postTokenForm({ address: nextClientAddress(), form: bogusRefresh })).status).not.toBe(HTTP_TOO_MANY_REQUESTS_STATUS_CODE);
  });

  it('refuses a token request without a client address', async () => {
    expect((await postTokenForm({ address: null, form: bogusRefresh })).status).toBe(HTTP_TOO_MANY_REQUESTS_STATUS_CODE);
  });
});
