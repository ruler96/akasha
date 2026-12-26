import { createHash, randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DIRECTORY_PREFIX, SERVER_ORIGIN, VERIFIER_BYTES } from './constants';
import { migrateDatabase, AiMode, startServer } from './server';
import type { RunningServerHandle } from './types/server.types';

const fileSystem = nodeFileSystemOf();

const REGISTER_ROUTE = '/register';
const AUTHORIZE_ROUTE = '/authorize';
const UNTRUSTED_CALLBACK = 'https://client.example.test/callback';
const CLIENT_NAME = 'Synthetic untrusted client';
const CONFIRMATION_FIELD = 'name="confirmedHost"';
const JSON_HEADERS = { 'content-type': 'application/json' };

let directory: string;
let server: RunningServerHandle;

async function registerUntrustedClient(): Promise<string> {
  const response = await fetch(`${SERVER_ORIGIN}${REGISTER_ROUTE}`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({
      client_name: CLIENT_NAME,
      redirect_uris: [UNTRUSTED_CALLBACK],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    }),
  });
  if (!response.ok) throw new Error(`Registration answered ${response.status}`);
  return ((await response.json()) as { client_id: string }).client_id;
}

function authorizationAddressOf({ clientId }: { clientId: string }): string {
  const verifier = randomBytes(VERIFIER_BYTES).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const parameters = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: UNTRUSTED_CALLBACK,
    state: 'synthetic-state',
    scope: '',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    resource: `${SERVER_ORIGIN}/mcp`,
  });
  return `${SERVER_ORIGIN}${AUTHORIZE_ROUTE}?${parameters.toString()}`;
}

beforeAll(async () => {
  directory = await fileSystem.makeTemporaryDirectory({ parent: tmpdir(), prefix: DIRECTORY_PREFIX });
  migrateDatabase({ directory });
  server = await startServer({ directory, variables: { TRUSTED_REDIRECT_URIS: '' }, ai: AiMode.Local });
});

afterAll(async () => {
  await server.stop();
  await fileSystem.removeTree({ path: directory });
});

describe('an empty trusted redirect allowlist', () => {
  it('shows the host confirmation screen for a non-loopback redirect instead of failing', async () => {
    const clientId = await registerUntrustedClient();
    const response = await fetch(authorizationAddressOf({ clientId }));
    expect(response.status).toBe(200);
    expect(await response.text()).toContain(CONFIRMATION_FIELD);
  });
});
