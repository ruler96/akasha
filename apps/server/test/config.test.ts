import { describe, expect, it } from 'vitest';
import {
  openRouterBaseUrlOf,
  optionalBindingOf,
  publicOriginOf,
  requiredBindingOf,
  trustedRedirectUrisOf,
} from '../src/adapters/environment';
import {
  BindingName,
  ConfigKey,
  ConfigurationError,
  isExtensionOriginOf,
  presentConfigOf,
  requiredConfigOf,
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

describe('requiredBindingOf', () => {
  it('returns a bound binding', () => {
    const directory = { prepare: () => null };
    expect(requiredBindingOf({ env: { DIRECTORY: directory } as unknown as Cloudflare.Env, name: BindingName.Directory })).toBe(directory);
  });

  it('throws a typed configuration error for a missing binding', () => {
    expect(() => requiredBindingOf({ env: {} as Cloudflare.Env, name: BindingName.Directory })).toThrow(ConfigurationError);
  });
});

describe('publicOriginOf', () => {
  it('returns the configured public origin', () => {
    expect(publicOriginOf({ env: { PUBLIC_ORIGIN: 'https://akasha.example' } as Cloudflare.Env })).toBe('https://akasha.example');
  });

  it('throws a typed configuration error when the public origin is missing', () => {
    expect(() => publicOriginOf({ env: {} as Cloudflare.Env })).toThrow(ConfigurationError);
  });
});

describe('optionalBindingOf', () => {
  it('returns undefined for a binding that is not configured', () => {
    expect(optionalBindingOf({ env: {} as Cloudflare.Env, name: BindingName.AuthorizeLimiter })).toBeUndefined();
  });
});

describe('trustedRedirectUrisOf', () => {
  it('returns the configured allowlist, empty included', () => {
    expect(trustedRedirectUrisOf({ env: { TRUSTED_REDIRECT_URIS: '' } as Cloudflare.Env })).toBe('');
  });

  it('throws a typed configuration error when the allowlist is missing', () => {
    expect(() => trustedRedirectUrisOf({ env: {} as Cloudflare.Env })).toThrow(ConfigurationError);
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

describe('openRouterBaseUrlOf', () => {
  it('fails when the OPENROUTER_BASE_URL variable is not set', () => {
    expect(() => openRouterBaseUrlOf({ env: { OPENROUTER_BASE_URL: undefined } as unknown as Cloudflare.Env })).toThrow(ConfigurationError);
  });
});
