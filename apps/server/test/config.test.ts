import { describe, expect, it } from 'vitest';
import { serverEnvironmentOf } from '../src/adapters/environment';
import { serverStoresOf } from '../src/adapters/server-stores';
import { isExtensionOriginOf } from '../src/configuration';

const COMPLETE_ENV = {
  PUBLIC_ORIGIN: 'https://akasha.example',
  TRUSTED_REDIRECT_URIS: '',
  OPENROUTER_BASE_URL: 'https://openrouter.ai/api/v1',
} as Cloudflare.Env;

function environmentOf(env: Partial<Cloudflare.Env>) {
  return serverEnvironmentOf({ env: { ...COMPLETE_ENV, ...env } as Cloudflare.Env });
}

describe('configuration', () => {
  it('returns the configured values, with an empty allowlist kept as configured', () => {
    expect(environmentOf({}).configuration()).toEqual({
      publicOrigin: 'https://akasha.example',
      trustedRedirectUris: '',
      modelGatewayBaseUrl: 'https://openrouter.ai/api/v1',
      operatorToken: null,
    });
  });

  it('returns the operator token when it is set', () => {
    expect(environmentOf({ OPERATOR_TOKEN: 'secret-token' }).configuration().operatorToken).toBe('secret-token');
  });

  it('names the missing public origin in the error', () => {
    expect(() => environmentOf({ PUBLIC_ORIGIN: undefined }).configuration()).toThrow('Missing configuration: PUBLIC_ORIGIN');
  });

  it('names an empty public origin in the error', () => {
    expect(() => environmentOf({ PUBLIC_ORIGIN: '' }).configuration()).toThrow('Empty configuration: PUBLIC_ORIGIN');
  });

  it('names the missing allowlist in the error', () => {
    expect(() => environmentOf({ TRUSTED_REDIRECT_URIS: undefined }).configuration()).toThrow(
      'Missing configuration: TRUSTED_REDIRECT_URIS',
    );
  });

  it('keeps the allowlist empty when it is set to an empty string', () => {
    expect(environmentOf({ TRUSTED_REDIRECT_URIS: '' }).configuration().trustedRedirectUris).toBe('');
  });

  it('fails loudly when the OpenRouter base URL is missing, so a deploy without it fails', () => {
    expect(() => environmentOf({ OPENROUTER_BASE_URL: undefined }).configuration()).toThrow('Missing configuration: OPENROUTER_BASE_URL');
  });

  it('rejects an OpenRouter base URL that is not absolute', () => {
    expect(() => environmentOf({ OPENROUTER_BASE_URL: 'openrouter.ai/api/v1' }).configuration()).toThrow(
      'Invalid configuration: OPENROUTER_BASE_URL',
    );
  });

  it('reads the verifier system URL only when it is asked for', () => {
    const environment = environmentOf({ JEV_SYSTEM_ONE_URL: undefined });
    expect(() => environment.verifierSystemUrl()).toThrow('Missing configuration: JEV_SYSTEM_ONE_URL');
  });

  it('reads the edge daily spend cap as a number', () => {
    expect(environmentOf({ EDGE_DAILY_SPEND_CAP_USD: '4.5' }).edgeDailySpendCapUsd()).toBe(4.5);
  });

  it('reads the edge total spend cap as a number', () => {
    expect(environmentOf({ EDGE_TOTAL_SPEND_CAP_USD: '6' }).edgeTotalSpendCapUsd()).toBe(6);
  });

  it('rejects a spend cap that is not a number', () => {
    expect(() => environmentOf({ EDGE_TOTAL_SPEND_CAP_USD: 'lots' }).edgeTotalSpendCapUsd()).toThrow(
      'Invalid configuration: EDGE_TOTAL_SPEND_CAP_USD',
    );
  });

  it('names a missing spend cap in the error', () => {
    expect(() => environmentOf({ EDGE_DAILY_SPEND_CAP_USD: undefined }).edgeDailySpendCapUsd()).toThrow(
      'Missing configuration: EDGE_DAILY_SPEND_CAP_USD',
    );
  });

  it('reads the directory binding and names it when missing', () => {
    const directory = {} as Cloudflare.Env['DIRECTORY'];
    expect(environmentOf({ DIRECTORY: directory }).directoryBinding()).toBe(directory);
    expect(() => environmentOf({ DIRECTORY: undefined }).directoryBinding()).toThrow('Missing binding: DIRECTORY');
  });

  it('fails the server assembly when env.DIRECTORY is missing in the deployment', () => {
    expect(() => serverStoresOf({ env: { OAUTH_KV: {}, BRAIN: {} } as unknown as Cloudflare.Env })).toThrow('Missing binding: DIRECTORY');
  });
});

describe('isExtensionOriginOf', () => {
  it('accepts a Chrome extension origin', () => {
    expect(isExtensionOriginOf({ origin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop' })).toBe(true);
  });

  it('rejects a web origin', () => {
    expect(isExtensionOriginOf({ origin: 'http://localhost:8787' })).toBe(false);
  });

  it('rejects a missing origin', () => {
    expect(isExtensionOriginOf({ origin: null })).toBe(false);
  });
});
