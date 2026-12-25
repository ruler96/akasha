import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/server';
import { expect } from 'vitest';
import { APPROVAL_ROUTE_PREFIX } from '../src/constants';
import { browserHeaders, ORIGIN_ADDRESS, RELYING_PARTY_ID } from './client';
import type { TestOwner } from './owners';
import type { AuthenticatorFlaws } from './software-authenticator';
import { workerFetch } from './adapters/runtime-harness';

export function approvalRoute({ id, step }: { id: string; step: string }): string {
  return `${ORIGIN_ADDRESS}${APPROVAL_ROUTE_PREFIX}${id}${step}`;
}

export function postApproval({
  id,
  step,
  body,
  origin = ORIGIN_ADDRESS,
}: {
  id: string;
  step: string;
  body: unknown;
  origin?: string;
}): Promise<Response> {
  return workerFetch(approvalRoute({ id, step }), { method: 'POST', headers: browserHeaders({ origin }), body: JSON.stringify(body) });
}

export async function approvalOptions({ id }: { id: string }): Promise<PublicKeyCredentialRequestOptionsJSON> {
  const response = await postApproval({ id, step: '/options', body: {} });
  expect(response.status).toBe(200);
  return response.json<PublicKeyCredentialRequestOptionsJSON>();
}

export async function submitApproval({
  id,
  owner,
  options,
  flaws = {},
  origin = ORIGIN_ADDRESS,
}: {
  id: string;
  owner: TestOwner;
  options: PublicKeyCredentialRequestOptionsJSON;
  flaws?: AuthenticatorFlaws;
  origin?: string;
}): Promise<Response> {
  const response = await owner.authenticator.assert({
    challenge: options.challenge,
    relyingPartyId: RELYING_PARTY_ID,
    origin: ORIGIN_ADDRESS,
    flaws,
  });
  return postApproval({ id, step: '/verify', body: { response }, origin });
}

export async function approve({ id, owner }: { id: string; owner: TestOwner }): Promise<Response> {
  return submitApproval({ id, owner, options: await approvalOptions({ id }) });
}
