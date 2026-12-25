import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DIRECTORY_PREFIX, SERVER_ORIGIN, VERIFIER_BYTES } from './constants';
import { migrateDatabase, AiMode, startServer, type RunningServer } from './server';
import { e2ePorts } from './e2e-ports';

const REGISTER_ROUTE = '/register';
const AUTHORIZE_ROUTE = '/authorize';
const UNTRUSTED_CALLBACK = 'https://client.example.test/callback';
const CLIENT_NAME = 'Synthetic untrusted client';
const CONFIRMATION_FIELD = 'name="confirmedHost"';
const JSON_HEADERS = { 'content-type': 'application/json' };

let directory: string;
let server: RunningServer;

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
  directory = await mkdtemp(join(tmpdir(), DIRECTORY_PREFIX));
  migrateDatabase({ directory, ports: e2ePorts });
  server = await startServer({ directory, variables: { TRUSTED_REDIRECT_URIS: '' }, ai: AiMode.Local, ports: e2ePorts });
});

afterAll(async () => {
  await server.stop();
  await rm(directory, { recursive: true, force: true });
});

describe('an empty trusted redirect allowlist', () => {
  it('shows the host confirmation screen for a non-loopback redirect instead of failing', async () => {
    const clientId = await registerUntrustedClient();
    const response = await fetch(authorizationAddressOf({ clientId }));
    expect(response.status).toBe(200);
    expect(await response.text()).toContain(CONFIRMATION_FIELD);
  });
});
