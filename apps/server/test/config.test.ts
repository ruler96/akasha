import { describe, expect, it } from 'vitest';
import { serverConfigurationOf } from '../src/adapters/environment';
import { serverStoresOf } from '../src/composition/server-stores';
import {
  BindingName,
  ConfigKey,
  ConfigurationError,
  isExtensionOriginOf,
  presentConfigOf,
  requiredBindingOf,
  requiredConfigOf,
  spendCapUsdOf,
  urlConfigOf,
} from '../src/configuration';

describe('requiredConfigOf', () => {
  it('returns a configured value', () => {
    expect(requiredConfigOf({ key: ConfigKey.PublicOrigin, value: 'https://akasha.example' })).toBe('https://akasha.example');
  });

  it('throws a typed configuration error for a missing value', () => {
    expect(() => requiredConfigOf({ key: ConfigKey.PublicOrigin, value: undefined })).toThrow(ConfigurationError);
  });

  it('throws a typed configuration error for an empty value', () => {
    expect(() => requiredConfigOf({ key: ConfigKey.PublicOrigin, value: '' })).toThrow(ConfigurationError);
  });

  it('names the Jev System One URL when it is missing, so a deploy without it fails loudly', () => {
    expect(() => requiredConfigOf({ key: ConfigKey.JevSystemOneUrl, value: undefined })).toThrow(
      `Missing configuration: ${ConfigKey.JevSystemOneUrl}`,
    );
    expect(ConfigKey.JevSystemOneUrl).toBe('JEV_SYSTEM_ONE_URL');
  });

  it('refuses an empty Jev System One URL, which would otherwise fail later inside fetch', () => {
    expect(() => requiredConfigOf({ key: ConfigKey.JevSystemOneUrl, value: '' })).toThrow(
      `Empty configuration: ${ConfigKey.JevSystemOneUrl}`,
    );
  });
});

describe('presentConfigOf', () => {
  it('returns a configured value', () => {
    expect(presentConfigOf({ key: ConfigKey.TrustedRedirectUris, value: 'https://app.example/callback' })).toBe(
      'https://app.example/callback',
    );
  });

  it('keeps an empty value as configured, so an empty allowlist is valid', () => {
    expect(presentConfigOf({ key: ConfigKey.TrustedRedirectUris, value: '' })).toBe('');
  });

  it('throws a typed configuration error for a missing value', () => {
    expect(() => presentConfigOf({ key: ConfigKey.TrustedRedirectUris, value: undefined })).toThrow(ConfigurationError);
  });
});

describe('isExtensionOriginOf', () => {
  it('recognises any chrome-extension origin', () => {
    expect(isExtensionOriginOf({ origin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop' })).toBe(true);
  });

  it('ignores origins that are not extensions, such as localhost', () => {
    expect(isExtensionOriginOf({ origin: 'http://localhost:8787' })).toBe(false);
  });

  it('ignores a request without an origin', () => {
    expect(isExtensionOriginOf({ origin: null })).toBe(false);
  });
});

describe('urlConfigOf', () => {
  it('returns a configured absolute URL', () => {
    expect(urlConfigOf({ key: ConfigKey.OpenRouterBaseUrl, value: 'https://openrouter.ai/api/v1' })).toBe('https://openrouter.ai/api/v1');
  });

  it('throws a typed configuration error for a missing OpenRouter base URL, so a deploy without it fails loudly', () => {
    expect(() => urlConfigOf({ key: ConfigKey.OpenRouterBaseUrl, value: undefined })).toThrow(
      `Missing configuration: ${ConfigKey.OpenRouterBaseUrl}`,
    );
    expect(ConfigKey.OpenRouterBaseUrl).toBe('OPENROUTER_BASE_URL');
  });

  it('refuses a value that is not an absolute URL', () => {
    expect(() => urlConfigOf({ key: ConfigKey.OpenRouterBaseUrl, value: 'openrouter.ai/api/v1' })).toThrow(
      `Invalid configuration: ${ConfigKey.OpenRouterBaseUrl}`,
    );
  });
});

describe('requiredBindingOf', () => {
  it('returns a bound binding', () => {
    const directory = { prepare: () => null };
    expect(requiredBindingOf({ name: BindingName.Directory, value: directory })).toBe(directory);
  });

  it('throws naming the binding when it is missing', () => {
    expect(() => requiredBindingOf({ name: BindingName.Directory, value: undefined })).toThrow('Missing binding: DIRECTORY');
  });

  it('fails the server assembly when env.DIRECTORY is missing in the deployment', () => {
    expect(() => serverStoresOf({ env: { OAUTH_KV: {}, BRAIN: {} } as unknown as Cloudflare.Env })).toThrow('Missing binding: DIRECTORY');
  });
});

describe('spendCapUsdOf', () => {
  it('reads the edge daily spend cap as a number', () => {
    expect(spendCapUsdOf({ key: ConfigKey.EdgeDailySpendCapUsd, value: '4.5' })).toBe(4.5);
  });

  it('fails the assembly naming the edge daily spend cap when it is missing', () => {
    expect(() => spendCapUsdOf({ key: ConfigKey.EdgeDailySpendCapUsd, value: undefined })).toThrow(
      'Missing configuration: EDGE_DAILY_SPEND_CAP_USD',
    );
  });

  it('refuses a value that is not a number', () => {
    expect(() => spendCapUsdOf({ key: ConfigKey.EdgeDailySpendCapUsd, value: 'many' })).toThrow(
      'Invalid configuration: EDGE_DAILY_SPEND_CAP_USD',
    );
  });
});

describe('edge total spend cap', () => {
  it('reads the edge total spend cap as a number', () => {
    expect(spendCapUsdOf({ key: ConfigKey.EdgeTotalSpendCapUsd, value: '6' })).toBe(6);
  });

  it('fails the assembly naming the edge total spend cap when it is missing', () => {
    expect(() => spendCapUsdOf({ key: ConfigKey.EdgeTotalSpendCapUsd, value: undefined })).toThrow(
      'Missing configuration: EDGE_TOTAL_SPEND_CAP_USD',
    );
  });

  it('refuses a value that is not a number', () => {
    expect(() => spendCapUsdOf({ key: ConfigKey.EdgeTotalSpendCapUsd, value: 'lots' })).toThrow(
      'Invalid configuration: EDGE_TOTAL_SPEND_CAP_USD',
    );
  });
});

describe('serverConfigurationOf', () => {
  const COMPLETE_ENV = {
    PUBLIC_ORIGIN: 'https://akasha.example',
    TRUSTED_REDIRECT_URIS: '',
    OPENROUTER_BASE_URL: 'https://openrouter.ai/api/v1',
  } as Cloudflare.Env;

  it('returns the configured values, with an empty allowlist kept as configured', () => {
    expect(serverConfigurationOf({ env: COMPLETE_ENV })).toEqual({
      publicOrigin: 'https://akasha.example',
      trustedRedirectUris: '',
      modelGatewayBaseUrl: 'https://openrouter.ai/api/v1',
      operatorToken: null,
    });
  });

  it('returns the operator token when it is set', () => {
    expect(serverConfigurationOf({ env: { ...COMPLETE_ENV, OPERATOR_TOKEN: 'secret-token' } as Cloudflare.Env }).operatorToken).toBe(
      'secret-token',
    );
  });

  it('throws a typed configuration error when the public origin is missing', () => {
    expect(() => serverConfigurationOf({ env: { ...COMPLETE_ENV, PUBLIC_ORIGIN: undefined } as unknown as Cloudflare.Env })).toThrow(
      ConfigurationError,
    );
  });

  it('throws a typed configuration error when the allowlist is missing', () => {
    expect(() =>
      serverConfigurationOf({ env: { ...COMPLETE_ENV, TRUSTED_REDIRECT_URIS: undefined } as unknown as Cloudflare.Env }),
    ).toThrow(ConfigurationError);
  });

  it('throws a typed configuration error when the OpenRouter base URL is missing, so a deploy without it fails loudly', () => {
    expect(() => serverConfigurationOf({ env: { ...COMPLETE_ENV, OPENROUTER_BASE_URL: undefined } as unknown as Cloudflare.Env })).toThrow(
      ConfigurationError,
    );
  });
});
