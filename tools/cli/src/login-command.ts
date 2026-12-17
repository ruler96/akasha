import { parseArgs } from 'node:util';
import {
  CODE_CHALLENGE_METHOD,
  DEFAULT_URL,
  INSECURE_ADDRESS_MESSAGE,
  LOGIN_TIMEOUT_MILLISECONDS,
  LOOPBACK_HOSTNAMES,
  SECURE_PROTOCOL,
} from './auth-constants';
import { startCallbackServer } from './callback-server';
import { createCodeChallenge, createState } from './code-challenge';
import { Command, LOGIN_USAGE } from './constants';
import type { Keychain } from './keychain';
import { authorizationAddress, exchangeAuthorizationCode, registerClient } from './oauth-client';
import type { Fetcher } from './protocol-client';

export type LoginArguments = { url: string };

export function parseLoginCommandLine({ argv }: { argv: string[] }): LoginArguments {
  const [command, ...rest] = argv;
  if (command !== Command.Login) throw new Error(LOGIN_USAGE);
  const { values } = parseArgs({ args: rest, options: { url: { type: 'string' } }, strict: true });
  return { url: values.url === undefined ? DEFAULT_URL : values.url };
}

export function originOfAddress({ address }: { address: string }): string {
  const parsed = new URL(address);
  const isLoopback = LOOPBACK_HOSTNAMES.includes(parsed.hostname);
  if (parsed.protocol !== SECURE_PROTOCOL && !isLoopback) throw new Error(INSECURE_ADDRESS_MESSAGE);
  return parsed.origin;
}

export async function runLogin({
  url,
  keychain,
  fetcher,
  openBrowser,
  announce,
  timeoutMilliseconds = LOGIN_TIMEOUT_MILLISECONDS,
}: {
  url: string;
  keychain: Keychain;
  fetcher: Fetcher;
  openBrowser: (target: { address: string }) => Promise<void>;
  announce: (line: string) => void;
  timeoutMilliseconds?: number;
}): Promise<void> {
  const origin = originOfAddress({ address: url });
  const state = createState();
  const { verifier, challenge } = createCodeChallenge();
  const callback = await startCallbackServer({ state, timeoutMilliseconds });
  try {
    const clientId = await registerClient({ origin, redirectUri: callback.redirectUri, fetcher });
    const address = authorizationAddress({ origin, clientId, redirectUri: callback.redirectUri, state, challenge });
    announce(`Opening ${address} (PKCE ${CODE_CHALLENGE_METHOD}); sign in with your passkey and choose the role`);
    const code = callback.code;
    await openBrowser({ address });
    const tokens = await exchangeAuthorizationCode({
      origin,
      clientId,
      redirectUri: callback.redirectUri,
      code: await code,
      verifier,
      fetcher,
    });
    await keychain.write({ host: new URL(origin).host, credentials: { url: origin, clientId, refreshToken: tokens.refreshToken } });
    announce(`Signed in to ${origin}; the refresh token is in the macOS Keychain`);
  } finally {
    callback.close();
  }
}

export async function runLogout({
  url,
  keychain,
  announce,
}: {
  url: string;
  keychain: Keychain;
  announce: (line: string) => void;
}): Promise<void> {
  await keychain.remove({ host: new URL(originOfAddress({ address: url })).host });
  announce(`Signed out of ${url}: the Keychain item was deleted`);
}
