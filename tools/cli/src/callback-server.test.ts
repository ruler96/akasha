import { afterEach, describe, expect, it } from 'vitest';
import { startCallbackServer, type CallbackServer } from './callback-server';

const STATE = 'expected-state';
const LONG_TIMEOUT_MILLISECONDS = 60_000;
const SHORT_TIMEOUT_MILLISECONDS = 50;
const STATUS_BAD_REQUEST = 400;
const STATUS_NOT_FOUND = 404;

let server: CallbackServer | null = null;

async function start({ timeoutMilliseconds = LONG_TIMEOUT_MILLISECONDS }: { timeoutMilliseconds?: number } = {}): Promise<CallbackServer> {
  server = await startCallbackServer({ state: STATE, timeoutMilliseconds });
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
});
