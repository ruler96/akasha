import { CODE_CHALLENGE_METHOD, type Fetcher } from '@akasha/client';
import { parseArgs } from 'node:util';
import { CLI_CLIENT_NAME, DEFAULT_URL, LOGIN_TIMEOUT_MILLISECONDS } from './auth-constants';

import { Command } from './constants';
import { createCodeChallenge, createState, type Keychain } from '@akasha/core';
import type { OAuthClientPort, SessionLock } from '@akasha/core';
import { CommandFailure } from './command-failure';
import { OutputTextKey, outputTemplateOf, type Random, type RecordDigestPort } from '@akasha/core';
import type { StartCallbackServer } from './types/callback-server.types';
import type { LoginArguments } from './types/login-command.types';

export function parseLoginCommandLine({ argv }: { argv: string[] }): LoginArguments {
  const [command, ...rest] = argv;
  if (command !== Command.Login) throw new CommandFailure({ key: OutputTextKey.UsageLogin, values: {} });
  const { values } = parseArgs({ args: rest, options: { url: { type: 'string' } }, strict: true });
  return { url: values.url === undefined ? DEFAULT_URL : values.url };
}

export async function runLogin({
  url,
  lock,
  keychain,
  oauthClient,
  fetcher,
  openBrowser,
  announce,
  locale,
  startCallback,
  random,
  digest,
  timeoutMilliseconds = LOGIN_TIMEOUT_MILLISECONDS,
}: {
  url: string;
  lock: SessionLock;
  keychain: Keychain;
  oauthClient: OAuthClientPort;
  fetcher: Fetcher;
  openBrowser: (target: { address: string }) => Promise<void>;
  announce: (line: string) => void;
  locale: string;
  startCallback: StartCallbackServer;
  random: Random;
  digest: RecordDigestPort;
  timeoutMilliseconds?: number;
}): Promise<void> {
  const origin = oauthClient.originOfAddress({ address: url });
  if (!keychain.isAvailable) throw new CommandFailure({ key: OutputTextKey.KeychainUnavailable, values: {} });
  const state = createState({ random });
  const { verifier, challenge } = await createCodeChallenge({ random, digest });
  const callback = await startCallback({ state, timeoutMilliseconds, locale });
  try {
    const clientId = await oauthClient.registerClient({
      origin,
      redirectUri: callback.redirectUri,
      clientName: CLI_CLIENT_NAME,
      fetcher,
    });
    const address = oauthClient.authorizationAddress({ origin, clientId, redirectUri: callback.redirectUri, state, challenge });
    announce(outputTemplateOf({ key: OutputTextKey.LoginOpening, locale, values: { address, method: CODE_CHALLENGE_METHOD } }).text);
    const [, code] = await Promise.all([openBrowser({ address }), callback.code]);
    const tokens = await oauthClient.exchangeAuthorizationCode({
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
    announce(outputTemplateOf({ key: OutputTextKey.LoginDone, locale, values: { origin } }).text);
  } finally {
    callback.close();
  }
}

export async function runLogout({
  url,
  keychain,
  oauthClient,
  announce,
  locale,
}: {
  url: string;
  keychain: Keychain;
  oauthClient: OAuthClientPort;
  announce: (line: string) => void;
  locale: string;
}): Promise<void> {
  await keychain.remove({ host: new URL(oauthClient.originOfAddress({ address: url })).host });
  announce(outputTemplateOf({ key: OutputTextKey.LogoutDone, locale, values: { url } }).text);
}
