import { testEnvironment, testWorker } from './adapters/test-worker';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import type { PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/server';
import { INVITE_ROUTE_PREFIX, INVITE_TTL_SECONDS, MILLISECONDS_PER_SECOND } from '../src/constants';
import { generateInviteToken, hashInviteToken } from '../src/invite-token';
import { ORIGIN_ADDRESS, RELYING_PARTY_ID, browserHeaders } from './client';
import type { AuthenticatorFlaws } from './software-authenticator';
import { SoftwareAuthenticator } from './software-authenticator';
import type { TestOwner } from './owners';
import { testRandom } from './system-random';

const BROWSER_LOCALE = { language: 'pt-BR', timeZone: 'America/Sao_Paulo' };

export const TEST_DISPLAY_NAME = 'Maria Souza';

export type SeededInvite = { token: string; tokenHash: string };

export async function seedInvite({
  ownerId,
  expiresInSeconds,
}: {
  ownerId: string | null;
  expiresInSeconds: number;
}): Promise<SeededInvite> {
  const token = generateInviteToken({ random: testRandom });
  const tokenHash = await hashInviteToken({ token });
  const now = Date.now();
  await testEnvironment.DIRECTORY.prepare(
    'INSERT INTO invites (token_hash, label, owner_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
  )
    .bind(
      tokenHash,
      'Test invite',
      ownerId,
      new Date(now).toISOString(),
      new Date(now + expiresInSeconds * MILLISECONDS_PER_SECOND).toISOString(),
    )
    .run();
  return { token, tokenHash };
}

export function seedOpenInvite({ ownerId }: { ownerId: string | null }): Promise<SeededInvite> {
  return seedInvite({ ownerId, expiresInSeconds: INVITE_TTL_SECONDS });
}

export function inviteUrl({ token, step }: { token: string; step: string }): string {
  return `${ORIGIN_ADDRESS}${INVITE_ROUTE_PREFIX}${token}${step}`;
}

export function fetchInvitePage({ token }: { token: string }): Promise<Response> {
  return testWorker.fetch(inviteUrl({ token, step: '' }));
}

export function requestRegistrationOptions({
  token,
  displayName,
  origin = ORIGIN_ADDRESS,
}: {
  token: string;
  displayName: string;
  origin?: string;
}): Promise<Response> {
  return testWorker.fetch(inviteUrl({ token, step: '/options' }), {
    method: 'POST',
    headers: browserHeaders({ origin }),
    body: JSON.stringify({ displayName }),
  });
}

export async function openRegistration({
  token,
}: {
  token: string;
}): Promise<{ options: PublicKeyCredentialCreationOptionsJSON; authenticator: SoftwareAuthenticator }> {
  const response = await requestRegistrationOptions({ token, displayName: TEST_DISPLAY_NAME });
  if (!response.ok) throw new Error(`Registration options refused: ${response.status}`);
  const options = await response.json<PublicKeyCredentialCreationOptionsJSON>();
  const authenticator = await SoftwareAuthenticator.create({ ownerId: isoBase64URL.toUTF8String(options.user.id) });
  return { options, authenticator };
}

export async function submitRegistration({
  token,
  options,
  authenticator,
  flaws,
  origin = ORIGIN_ADDRESS,
}: {
  token: string;
  options: PublicKeyCredentialCreationOptionsJSON;
  authenticator: SoftwareAuthenticator;
  flaws: AuthenticatorFlaws;
  origin?: string;
}): Promise<Response> {
  const response = await authenticator.register({
    challenge: options.challenge,
    relyingPartyId: RELYING_PARTY_ID,
    origin: ORIGIN_ADDRESS,
    flaws,
  });
  return testWorker.fetch(inviteUrl({ token, step: '/verify' }), {
    method: 'POST',
    headers: browserHeaders({ origin }),
    body: JSON.stringify({ browser: BROWSER_LOCALE, response }),
  });
}

export async function enroll({
  token,
  flaws,
}: {
  token: string;
  flaws: AuthenticatorFlaws;
}): Promise<{ response: Response; owner: TestOwner }> {
  const { options, authenticator } = await openRegistration({ token });
  const response = await submitRegistration({ token, options, authenticator, flaws });
  return { response, owner: { ownerId: isoBase64URL.toUTF8String(options.user.id), authenticator } };
}

export async function countRows({ table }: { table: string }): Promise<number> {
  const row = await testEnvironment.DIRECTORY.prepare(`SELECT COUNT(*) AS total FROM ${table}`).first<{ total: number }>();
  if (row === null) throw new Error('Count unavailable');
  return row.total;
}
