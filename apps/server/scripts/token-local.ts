import { randomBytes } from 'node:crypto';
import { AgentRole } from '@akasha/core';
import { AUTHORIZE_ROUTE, REGISTER_ROUTE, TOKEN_ROUTE } from '../src/constants';

const ORIGIN_ADDRESS = 'http://localhost:8787';
const RESOURCE_ADDRESS = `${ORIGIN_ADDRESS}/mcp`;
const CALLBACK_ADDRESS = 'http://127.0.0.1:53682/callback';
const JSON_HEADERS = { 'content-type': 'application/json' };
const FORM_HEADERS = { 'content-type': 'application/x-www-form-urlencoded' };
const LOCAL_CLIENT_NAME = 'Local test client';
const LOCAL_STATE = 'local-token';

type VerifierPair = { verifier: string; challenge: string };

type IssuedToken = {
  role: AgentRole;
  clientId: string;
  resource: string;
  access_token: string;
  refresh_token: string;
  expires_in: number;
};

function readRole({ args }: { args: string[] }): AgentRole {
  const role = Object.values(AgentRole).find((value) => value === args[0]);
  if (role === undefined) throw new Error(`Invalid role. Use one of: ${Object.values(AgentRole).join(', ')}`);
  return role;
}

function readSecret({ environment }: { environment: NodeJS.ProcessEnv }): string {
  const secret = environment.OWNER_SECRET;
  if (secret === undefined) throw new Error('OWNER_SECRET missing from the environment (set it in the shell before running)');
  return secret;
}

async function readJsonOrFail<Body>({ response }: { response: Response }): Promise<Body> {
  if (!response.ok) throw new Error(`Failure ${response.status}: ${await response.text()}`);
  return (await response.json()) as Body;
}

async function generateVerifierPair(): Promise<VerifierPair> {
  const verifier = randomBytes(32).toString('base64url');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: Buffer.from(digest).toString('base64url') };
}

async function registerClient(): Promise<string> {
  const response = await fetch(`${ORIGIN_ADDRESS}${REGISTER_ROUTE}`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({
      client_name: LOCAL_CLIENT_NAME,
      redirect_uris: [CALLBACK_ADDRESS],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    }),
  });
  const body = await readJsonOrFail<{ client_id: string }>({ response });
  return body.client_id;
}

async function requestAuthorizationCode({
  clientId,
  challenge,
  secret,
  role,
}: {
  clientId: string;
  challenge: string;
  secret: string;
  role: AgentRole;
}): Promise<string> {
  const parameters = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: CALLBACK_ADDRESS,
    state: LOCAL_STATE,
    scope: '',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    resource: RESOURCE_ADDRESS,
  });
  const response = await fetch(`${ORIGIN_ADDRESS}${AUTHORIZE_ROUTE}?${parameters.toString()}`, {
    method: 'POST',
    headers: FORM_HEADERS,
    body: new URLSearchParams({ secret, role }).toString(),
    redirect: 'manual',
  });
  const location = response.headers.get('Location');
  if (location === null) throw new Error(`Authorization refused: ${response.status}`);
  const code = new URL(location).searchParams.get('code');
  if (code === null) throw new Error('Redirect without authorization code');
  return code;
}

async function issueToken({ role, secret }: { role: AgentRole; secret: string }): Promise<IssuedToken> {
  const clientId = await registerClient();
  const { verifier, challenge } = await generateVerifierPair();
  const code = await requestAuthorizationCode({ clientId, challenge, secret, role });
  const response = await fetch(`${ORIGIN_ADDRESS}${TOKEN_ROUTE}`, {
    method: 'POST',
    headers: FORM_HEADERS,
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: CALLBACK_ADDRESS,
      client_id: clientId,
      code_verifier: verifier,
      resource: RESOURCE_ADDRESS,
    }).toString(),
  });
  const body = await readJsonOrFail<Omit<IssuedToken, 'role' | 'clientId' | 'resource'>>({ response });
  return { role, clientId, resource: RESOURCE_ADDRESS, ...body };
}

async function main(): Promise<void> {
  const role = readRole({ args: process.argv.slice(2) });
  const secret = readSecret({ environment: process.env });
  const token = await issueToken({ role, secret });
  console.log(JSON.stringify(token, null, 2));
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
