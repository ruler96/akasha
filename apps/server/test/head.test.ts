import { describe, expect, it } from 'vitest';
import { HTTP_NOT_FOUND_STATUS_CODE, HTTP_OK_STATUS_CODE } from '@akasha/core';
import { authorizationUrl, fetchFromNewAddress, generateVerifierPair, registerClient, RESOURCE_ADDRESS } from './client';
import { inviteUrl, seedOpenInvite } from './invite-client';

const NONCE_PATTERN = /nonce-[A-Za-z0-9_-]+/g;

function headersOf({ response }: { response: Response }): [string, string][] {
  return [...response.headers.entries()].map(([name, value]): [string, string] => [name, value.replace(NONCE_PATTERN, 'nonce-')]).sort();
}

async function expectHeadLikeGet({ url, status }: { url: string; status: number }): Promise<void> {
  const get = await fetchFromNewAddress({ url });
  const head = await fetchFromNewAddress({ url, init: { method: 'HEAD' } });
  expect(get.status).toBe(status);
  expect(head.status).toBe(status);
  expect(headersOf({ response: head })).toEqual(headersOf({ response: get }));
  expect(await head.text()).toBe('');
  expect((await get.text()).length).toBeGreaterThan(0);
}

describe('HEAD for link previewers', () => {
  it('answers the invite page like GET without a body', async () => {
    const { token } = await seedOpenInvite({ ownerId: null });
    await expectHeadLikeGet({ url: inviteUrl({ token, step: '' }), status: HTTP_OK_STATUS_CODE });
  });

  it('answers an invalid invite like GET without a body', async () => {
    await expectHeadLikeGet({ url: inviteUrl({ token: 'A'.repeat(43), step: '' }), status: HTTP_NOT_FOUND_STATUS_CODE });
  });

  it('answers the authorization page like GET without a body', async () => {
    const clientId = await registerClient();
    const { challenge } = await generateVerifierPair();
    await expectHeadLikeGet({ url: authorizationUrl({ clientId, challenge, resource: RESOURCE_ADDRESS }), status: HTTP_OK_STATUS_CODE });
  });
});
