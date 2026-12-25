import { testWorker } from './adapters/test-worker';
import { type Fetcher, oauthClientOf } from '@akasha/client';
import { brainConnectionOf } from './adapters/brain-connection';
import { AgentRole, HTTP_BAD_REQUEST_STATUS_CODE, Tool, type Random } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { createCodeChallenge } from '../../../tools/cli/src/code-challenge';
import { serverRecordDigest } from '../src/sha256-hex';
import { createFakeKeychain } from '../../../tools/cli/test/fakes/fake-keychain';
import { authorizedSession } from '../../../tools/cli/src/session';
import type { SessionLock } from '../../../tools/cli/src/session-lock';
import { fetchWhoami } from '../../../tools/cli/src/whoami-command';
import { CALLBACK_ADDRESS, nextClientAddress, ORIGIN_ADDRESS, refreshToken, signIn } from './client';
import { primaryOwner } from './owners';

const HOST = 'localhost:8787';
const CLI_CLIENT_NAME = 'akasha CLI';
const MINUTE_MS = 60 * 1000;
const REFRESH_ACCESS_WINDOW_MS = 16 * MINUTE_MS;
const webCryptoRandom: Random = {
  uuid: () => crypto.randomUUID(),
  fraction: () => Math.random(),
  bytes: ({ length }) => crypto.getRandomValues(new Uint8Array(length)),
};
const passThroughLock: SessionLock = { run: (work) => work({ waitedMilliseconds: 0, isTakenOver: false }) };

const workerFetcher: Fetcher = (input, init) => {
  const headers = new Headers(init?.headers);
  headers.set('cf-connecting-ip', nextClientAddress());
  headers.set('host', HOST);
  return testWorker.fetch(String(input), { ...init, headers });
};

async function signInThroughTheCli({ role }: { role: AgentRole }) {
  const clientId = await oauthClientOf().registerClient({
    origin: ORIGIN_ADDRESS,
    redirectUri: CALLBACK_ADDRESS,
    clientName: CLI_CLIENT_NAME,
    fetcher: workerFetcher,
  });
  const { verifier, challenge } = await createCodeChallenge({ random: webCryptoRandom, digest: serverRecordDigest });
  const address = oauthClientOf().authorizationAddress({
    origin: ORIGIN_ADDRESS,
    clientId,
    redirectUri: CALLBACK_ADDRESS,
    state: 'cli-state',
    challenge,
  });
  const response = await signIn({ url: address, owner: primaryOwner(), role });
  const { redirectTo } = await response.json<{ redirectTo: string }>();
  const redirect = new URL(redirectTo);
  expect(redirect.searchParams.get('state')).toBe('cli-state');
  const code = redirect.searchParams.get('code');
  if (code === null) throw new Error('Redirect without code');
  const tokens = await oauthClientOf().exchangeAuthorizationCode({
    origin: ORIGIN_ADDRESS,
    clientId,
    redirectUri: CALLBACK_ADDRESS,
    code,
    verifier,
    fetcher: workerFetcher,
  });
  return { clientId, tokens };
}

describe('CLI session against the worker', () => {
  it('signs in as a public loopback client, rotates the refresh token on every use and reads the status', async () => {
    const { clientId, tokens } = await signInThroughTheCli({ role: AgentRole.Owner });
    const keychain = createFakeKeychain();
    keychain.items.set(HOST, { url: ORIGIN_ADDRESS, clientId, refreshToken: tokens.refreshToken });
    let now = 0;
    const { session, fetcher } = await authorizedSession({
      credentials: { url: ORIGIN_ADDRESS, clientId, refreshToken: tokens.refreshToken },
      keychain,
      lock: passThroughLock,
      fetcher: workerFetcher,
      clock: () => now,
    });
    const rotated = keychain.items.get(HOST);
    expect(rotated?.refreshToken).not.toBe(tokens.refreshToken);
    expect((await fetchWhoami({ brain: brainConnectionOf({ session, fetcher }) })).role).toBe(AgentRole.Owner);
    now += REFRESH_ACCESS_WINDOW_MS;
    expect(await brainConnectionOf({ session, fetcher }).callToolText({ name: Tool.Status, toolArguments: {} })).toContain(
      'untrusted_content',
    );
    expect(keychain.items.get(HOST)?.refreshToken).not.toBe(rotated?.refreshToken);
    expect(keychain.events).toHaveLength(2);
  });

  it('a refresh token that was already rotated is refused by the server', async () => {
    const { clientId, tokens } = await signInThroughTheCli({ role: AgentRole.Owner });
    const keychain = createFakeKeychain();
    const credentials = { url: ORIGIN_ADDRESS, clientId, refreshToken: tokens.refreshToken };
    keychain.items.set(HOST, credentials);
    await authorizedSession({ credentials, keychain, lock: passThroughLock, fetcher: workerFetcher, clock: () => 0 });
    const reuse = await refreshToken({ clientId, refreshToken: tokens.refreshToken });
    expect(reuse.status).toBe(HTTP_BAD_REQUEST_STATUS_CODE);
  });
});
