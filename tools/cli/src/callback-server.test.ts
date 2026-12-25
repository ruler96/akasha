import { DEFAULT_LOCALE, PORTUGUESE_LOCALE } from '@akasha/core';
import { afterEach, describe, expect, it } from 'vitest';
import { callbackServerStarterOf } from './callback-server';
import type { CallbackServer } from './types/callback-server.types';
import { nodeLoopbackListener } from '@akasha/loopback-listener-adapters';

const startCallbackServer = callbackServerStarterOf({ listen: nodeLoopbackListener() });

const STATE = 'expected-state';
const LONG_TIMEOUT_MILLISECONDS = 60_000;
const SHORT_TIMEOUT_MILLISECONDS = 50;
const STATUS_BAD_REQUEST = 400;
const STATUS_NOT_FOUND = 404;

let server: CallbackServer | null = null;

async function start({
  timeoutMilliseconds = LONG_TIMEOUT_MILLISECONDS,
  locale = DEFAULT_LOCALE,
}: { timeoutMilliseconds?: number; locale?: string } = {}): Promise<CallbackServer> {
  server = await startCallbackServer({ locale, state: STATE, timeoutMilliseconds });
  return server;
}

afterEach(() => {
  if (server !== null) server.close();
  server = null;
});

describe('callback server', () => {
  it('listens on a loopback port and hands over the code for the right state', async () => {
    const callback = await start();
    expect(callback.redirectUri).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/);
    const response = await fetch(`${callback.redirectUri}?state=${STATE}&code=abc`);
    expect(response.status).toBe(200);
    expect(await callback.code).toBe('abc');
  });

  it('rejects a wrong state and keeps waiting for the right one', async () => {
    const callback = await start();
    const wrong = await fetch(`${callback.redirectUri}?state=other&code=stolen`);
    expect(wrong.status).toBe(STATUS_BAD_REQUEST);
    const missing = await fetch(`${callback.redirectUri}?code=stolen`);
    expect(missing.status).toBe(STATUS_BAD_REQUEST);
    await fetch(`${callback.redirectUri}?state=${STATE}&code=real`);
    expect(await callback.code).toBe('real');
  });

  it('answers 404 outside the callback path', async () => {
    const callback = await start();
    const response = await fetch(callback.redirectUri.replace('/callback', '/elsewhere'));
    expect(response.status).toBe(STATUS_NOT_FOUND);
  });

  it('fails when the authorization server reports an error', async () => {
    const callback = await start();
    const result = expect(callback.code).rejects.toThrow('Sign-in refused: access_denied');
    await fetch(`${callback.redirectUri}?state=${STATE}&error=access_denied`);
    await result;
  });

  it('times out when nobody comes back', async () => {
    const callback = await start({ timeoutMilliseconds: SHORT_TIMEOUT_MILLISECONDS });
    await expect(callback.code).rejects.toThrow('Sign-in timed out');
  });

  it('serves the pages in English and in Portuguese', async () => {
    const english = await start();
    const englishPage = await fetch(`${english.redirectUri}?state=${STATE}&code=abc`);
    expect(await englishPage.text()).toBe('<!doctype html><title>akasha</title><p>Signed in. You can close this tab.');
    const refused = await fetch(`${english.redirectUri}?state=other`);
    expect(await refused.text()).toBe('Invalid state');
    english.close();
    const portuguese = await start({ locale: PORTUGUESE_LOCALE });
    const portuguesePage = await fetch(`${portuguese.redirectUri}?state=${STATE}&code=abc`);
    expect(await portuguesePage.text()).toBe('<!doctype html><title>akasha</title><p>Conectado. Você pode fechar esta aba.');
    expect(await (await fetch(`${portuguese.redirectUri}?state=other`)).text()).toBe('Estado inválido');
    expect(await (await fetch(portuguese.redirectUri.replace('/callback', '/elsewhere'))).text()).toBe('Não encontrado');
  });
});
