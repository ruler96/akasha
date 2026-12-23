import {
  CODE_CHALLENGE_METHOD,
  authorizationAddress,
  exchangeAuthorizationCode,
  originOfAddress,
  registerClient,
  type Fetcher,
} from '@akasha/client';
import { parseArgs } from 'node:util';
import { CLI_CLIENT_NAME, DEFAULT_URL, LOGIN_TIMEOUT_MILLISECONDS, UNSUPPORTED_PLATFORM_MESSAGE } from './auth-constants';
import type { startCallbackServer } from './callback-server';
import { createCodeChallenge, createState } from './code-challenge';
import { Command, LOGIN_USAGE } from './constants';
import type { Keychain } from './keychain';
import type { SessionLock } from './session-lock';

export type LoginArguments = { url: string };

export function parseLoginCommandLine({ argv }: { argv: string[] }): LoginArguments {
  const [command, ...rest] = argv;
  if (command !== Command.Login) throw new Error(LOGIN_USAGE);
  const { values } = parseArgs({ args: rest, options: { url: { type: 'string' } }, strict: true });
  return { url: values.url === undefined ? DEFAULT_URL : values.url };
}

export async function runLogin({
  url,
  lock,
  keychain,
  fetcher,
  openBrowser,
  announce,
  startCallback,
  timeoutMilliseconds = LOGIN_TIMEOUT_MILLISECONDS,
}: {
  url: string;
  lock: SessionLock;
  keychain: Keychain;
  fetcher: Fetcher;
  openBrowser: (target: { address: string }) => Promise<void>;
  announce: (line: string) => void;
  startCallback: typeof startCallbackServer;
  timeoutMilliseconds?: number;
}): Promise<void> {
  const origin = originOfAddress({ address: url });
  if (!keychain.isAvailable) throw new Error(UNSUPPORTED_PLATFORM_MESSAGE);
  const state = createState();
  const { verifier, challenge } = createCodeChallenge();
  const callback = await startCallback({ state, timeoutMilliseconds });
  try {
    const clientId = await registerClient({ origin, redirectUri: callback.redirectUri, clientName: CLI_CLIENT_NAME, fetcher });
    const address = authorizationAddress({ origin, clientId, redirectUri: callback.redirectUri, state, challenge });
    announce(`Opening ${address} (PKCE ${CODE_CHALLENGE_METHOD}); sign in with your passkey and choose the role`);
    const [, code] = await Promise.all([openBrowser({ address }), callback.code]);
    const tokens = await exchangeAuthorizationCode({
      origin,
      clientId,
      redirectUri: callback.redirectUri,
      code,
      verifier,
      fetcher,
    });
    await lock.run(() =>
      keychain.write({ host: new URL(origin).host, credentials: { url: origin, clientId, refreshToken: tokens.refreshToken } }),
    );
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
