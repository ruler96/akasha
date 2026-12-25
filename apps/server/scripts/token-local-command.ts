import {
  AgentRole,
  DEFAULT_TIME_ZONE,
  PORTUGUESE_LOCALE,
  type Clock,
  type PasskeyAuthenticator,
  type PasskeyAuthenticatorFactory,
  type RecordDigestPort,
  type Random,
} from '@akasha/core';
import type { Fetcher } from '@akasha/client';
import { base64UrlOf } from '../src/base64-url';
import { AUTHORIZE_OPTIONS_ROUTE, AUTHORIZE_ROUTE, REGISTER_ROUTE, RESOURCE_ROUTE, TOKEN_ROUTE } from '../src/constants';
import { readFlagValue } from './flags';
import { assertLocalOrigin, existingOwnerIdOf, ownerStatements, passkeyStatementOf } from './local-origin';
import type { ServerDatabase } from '../src/types/script-ports.types';

const DEFAULT_ORIGIN = 'http://localhost:8787';
const CALLBACK_ADDRESS = 'http://127.0.0.1:53682/callback';
const CONFIRMED_CALLBACK_HOST = '127.0.0.1';
const LOCAL_BROWSER = { language: PORTUGUESE_LOCALE, timeZone: DEFAULT_TIME_ZONE };
const JSON_HEADERS = { 'content-type': 'application/json' };
const FORM_HEADERS = { 'content-type': 'application/x-www-form-urlencoded' };
const LOCAL_CLIENT_NAME = 'Local test client';
const LOCAL_STATE = 'local-token';
const LOCAL_DISPLAY_NAME = 'Local owner';
const LOCAL_ADDRESS = '127.0.0.1';
const HEX_BYTE_WIDTH = 2;
const HEX_RADIX = 16;
const VERIFIER_BYTES = 32;
const ORIGIN_FLAG = '--origin';
const PERSIST_TO_FLAG = '--persist-to';
const OWNER_ID_FLAG = '--owner-id';

export type LocalTokenPorts = {
  httpFetch: Fetcher;
  database: ServerDatabase;
  random: Random;
  digest: RecordDigestPort;
  clock: Clock;
  authenticators: PasskeyAuthenticatorFactory;
};

export type IssuedToken = {
  role: AgentRole;
  ownerId: string;
  clientId: string;
  resource: string;
  access_token: string;
  refresh_token: string;
  expires_in: number;
};

type VerifierPair = { verifier: string; challenge: string };

type SignInOptions = { challenge: string };

function readRole({ args }: { args: string[] }): AgentRole {
  const role = Object.values(AgentRole).find((value) => value === args[0]);
  if (role === undefined) throw new Error(`Invalid role. Use one of: ${Object.values(AgentRole).join(', ')}`);
  return role;
}

function readOrigin({ args }: { args: string[] }): string {
  const origin = readFlagValue({ args, flag: ORIGIN_FLAG });
  if (origin === null) return DEFAULT_ORIGIN;
  return origin;
}

async function readJsonOrFail<Body>({ response }: { response: Response }): Promise<Body> {
  if (!response.ok) throw new Error(`Failure ${response.status}: ${await response.text()}`);
  return (await response.json()) as Body;
}

function bytesOfHexOf({ hex }: { hex: string }): Uint8Array {
  return Uint8Array.from({ length: hex.length / HEX_BYTE_WIDTH }, (_, index) =>
    Number.parseInt(hex.slice(index * HEX_BYTE_WIDTH, (index + 1) * HEX_BYTE_WIDTH), HEX_RADIX),
  );
}

async function generateVerifierPair({ ports }: { ports: LocalTokenPorts }): Promise<VerifierPair> {
  const verifier = base64UrlOf({ bytes: ports.random.bytes({ length: VERIFIER_BYTES }) });
  const challenge = base64UrlOf({ bytes: bytesOfHexOf({ hex: await ports.digest.digestOf({ text: verifier }) }) });
  return { verifier, challenge };
}

function hexOf({ bytes }: { bytes: Uint8Array }): string {
  return Array.from(bytes, (byte) => byte.toString(HEX_RADIX).padStart(HEX_BYTE_WIDTH, '0')).join('');
}

function createLocalOwner({
  ports,
  authenticator,
  ownerId,
  persistTo,
  isNewOwner,
}: {
  ports: LocalTokenPorts;
  authenticator: PasskeyAuthenticator;
  ownerId: string;
  persistTo: string | null;
  isNewOwner: boolean;
}): void {
  const passkey = {
    ownerId,
    credentialId: authenticator.credentialIdText,
    publicKeyHex: hexOf({ bytes: authenticator.publicKeyCose }),
    createdAt: new Date(ports.clock.now()).toISOString(),
  };
  const statement = isNewOwner ? ownerStatements({ ...passkey, displayName: LOCAL_DISPLAY_NAME }) : passkeyStatementOf(passkey);
  ports.database.execute({ statement, isRemote: false, persistTo });
}

async function registerClient({ ports, origin }: { ports: LocalTokenPorts; origin: string }): Promise<string> {
  const response = await ports.httpFetch(`${origin}${REGISTER_ROUTE}`, {
    method: 'POST',
    headers: { ...JSON_HEADERS, 'cf-connecting-ip': LOCAL_ADDRESS },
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
  ports,
  origin,
  clientId,
  challenge,
  role,
  authenticator,
}: {
  ports: LocalTokenPorts;
  origin: string;
  clientId: string;
  challenge: string;
  role: AgentRole;
  authenticator: PasskeyAuthenticator;
}): Promise<string> {
  const parameters = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: CALLBACK_ADDRESS,
    state: LOCAL_STATE,
    scope: '',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    resource: `${origin}${RESOURCE_ROUTE}`,
  });
  const headers = { ...JSON_HEADERS, origin, 'cf-connecting-ip': LOCAL_ADDRESS };
  const optionsResponse = await ports.httpFetch(`${origin}${AUTHORIZE_OPTIONS_ROUTE}?${parameters.toString()}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ role, confirmedHost: CONFIRMED_CALLBACK_HOST }),
  });
  const options = await readJsonOrFail<SignInOptions>({ response: optionsResponse });
  const assertion = await authenticator.assert({
    challenge: options.challenge,
    relyingPartyId: new URL(origin).hostname,
    origin,
  });
  const response = await ports.httpFetch(`${origin}${AUTHORIZE_ROUTE}?${parameters.toString()}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ role, confirmedHost: CONFIRMED_CALLBACK_HOST, browser: LOCAL_BROWSER, response: assertion }),
  });
  const { redirectTo } = await readJsonOrFail<{ redirectTo: string }>({ response });
  const code = new URL(redirectTo).searchParams.get('code');
  if (code === null) throw new Error('Redirect without authorization code');
  return code;
}

async function issueToken({
  ports,
  origin,
  role,
  persistTo,
  existingOwnerId,
}: {
  ports: LocalTokenPorts;
  origin: string;
  role: AgentRole;
  persistTo: string | null;
  existingOwnerId: string | null;
}): Promise<IssuedToken> {
  const ownerId = existingOwnerId === null ? ports.random.uuid() : existingOwnerId;
  const authenticator = await ports.authenticators.create({ ownerId });
  createLocalOwner({ ports, authenticator, ownerId, persistTo, isNewOwner: existingOwnerId === null });
  const resource = `${origin}${RESOURCE_ROUTE}`;
  const clientId = await registerClient({ ports, origin });
  const { verifier, challenge } = await generateVerifierPair({ ports });
  const code = await requestAuthorizationCode({ ports, origin, clientId, challenge, role, authenticator });
  const response = await ports.httpFetch(`${origin}${TOKEN_ROUTE}`, {
    method: 'POST',
    headers: FORM_HEADERS,
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: CALLBACK_ADDRESS,
      client_id: clientId,
      code_verifier: verifier,
      resource,
    }).toString(),
  });
  const body = await readJsonOrFail<Omit<IssuedToken, 'role' | 'ownerId' | 'clientId' | 'resource'>>({ response });
  return { role, ownerId, clientId, resource, ...body };
}

export async function issueLocalTokenOf({ args, ports }: { args: string[]; ports: LocalTokenPorts }): Promise<IssuedToken> {
  const role = readRole({ args });
  const origin = assertLocalOrigin({ origin: readOrigin({ args }) }).origin;
  const persistTo = readFlagValue({ args, flag: PERSIST_TO_FLAG });
  const existingOwnerFlag = readFlagValue({ args, flag: OWNER_ID_FLAG });
  const existingOwnerId = existingOwnerFlag === null ? null : existingOwnerIdOf({ value: existingOwnerFlag });
  return issueToken({ ports, origin, role, persistTo, existingOwnerId });
}
