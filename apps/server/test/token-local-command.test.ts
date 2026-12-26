import { describe, expect, it } from 'vitest';
import { systemClock, AgentRole, LocaleSource, type LocalEnrollmentRecord } from '@akasha/core';
import { systemPasskeyAuthenticator } from '@akasha/software-authenticator';
import { AUTHORIZE_OPTIONS_ROUTE, AUTHORIZE_ROUTE, REGISTER_ROUTE, TOKEN_ROUTE } from '../src/constants';
import { issueLocalTokenOf } from '../scripts/token-local-command';
import { type LocalTokenPorts } from '../scripts/types/token-local-command.types';
import { bytesSha256Hex, sha256Hex } from '../src/sha256-hex';
import { testRandom } from './system-random';

const ORIGIN = 'http://localhost:8787';
const CLIENT_ID = 'client-1';
const CHALLENGE = 'challenge-1';
const CODE = 'code-1';
const ACCESS_TOKEN = 'access-1';
const REFRESH_TOKEN = 'refresh-1';

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
}

function fakeServerFetch(): LocalTokenPorts['httpFetch'] {
  return async (input) => {
    const url = String(input);
    if (url.includes(REGISTER_ROUTE)) return jsonResponse({ client_id: CLIENT_ID });
    if (url.includes(AUTHORIZE_OPTIONS_ROUTE)) return jsonResponse({ challenge: CHALLENGE });
    if (url.includes(AUTHORIZE_ROUTE)) return jsonResponse({ redirectTo: `http://127.0.0.1:53682/callback?code=${CODE}` });
    if (url.includes(TOKEN_ROUTE)) return jsonResponse({ access_token: ACCESS_TOKEN, refresh_token: REFRESH_TOKEN, expires_in: 3600 });
    return new Response('unexpected route', { status: 500 });
  };
}

function portsWithEnrollments(enrollments: LocalEnrollmentRecord[]): LocalTokenPorts {
  return {
    httpFetch: fakeServerFetch(),
    localOwnerRepositoryOf: () => ({
      enrollPasskey: async ({ enrollment }) => {
        enrollments.push(enrollment);
      },
    }),
    random: testRandom,
    digest: { digestOf: sha256Hex, digestOfBytes: bytesSha256Hex },
    clock: systemClock,
    authenticators: { create: systemPasskeyAuthenticator },
  };
}

describe('local token issuance', () => {
  it('registers a client, signs in and returns the issued tokens while recording the new owner', async () => {
    const enrollments: LocalEnrollmentRecord[] = [];
    const issued = await issueLocalTokenOf({
      args: [AgentRole.Owner, '--origin', ORIGIN],
      ports: portsWithEnrollments(enrollments),
    });
    expect(issued).toMatchObject({
      role: AgentRole.Owner,
      clientId: CLIENT_ID,
      access_token: ACCESS_TOKEN,
      refresh_token: REFRESH_TOKEN,
      expires_in: 3600,
    });
    expect(issued.ownerId).toMatch(/^[0-9a-f-]{36}$/);
    expect(enrollments).toEqual([
      {
        ownerId: issued.ownerId,
        passkey: expect.objectContaining({ credentialId: expect.any(String), publicKeyHex: expect.any(String) }),
        newOwner: expect.objectContaining({ displayName: 'Local owner', localeSource: LocaleSource.Fallback }),
      },
    ]);
  });

  it('refuses a role that is not one of the agent roles', async () => {
    await expect(issueLocalTokenOf({ args: ['nobody'], ports: portsWithEnrollments([]) })).rejects.toThrow('Invalid role');
  });
});
