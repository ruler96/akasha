import { describe, expect, it } from 'vitest';
import {
  BindingName,
  ConfigKey,
  allowedOriginHostnamesOf,
  ConfigurationError,
  isUntrustedExtensionOriginOf,
  optionalBindingOf,
  presentConfigOf,
  publicOriginOf,
  requiredBindingOf,
  requiredConfigOf,
  trustedRedirectUrisOf,
} from '../src/config';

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

describe('isUntrustedExtensionOriginOf', () => {
  const TRUSTED_ID = 'abcdefghijklmnopabcdefghijklmnop';

  it('accepts a listed extension origin exactly', () => {
    expect(isUntrustedExtensionOriginOf({ origin: `chrome-extension://${TRUSTED_ID}`, trustedExtensionIds: [TRUSTED_ID] })).toBe(false);
  });

  it('refuses an extension ID that is not listed', () => {
    expect(
      isUntrustedExtensionOriginOf({ origin: 'chrome-extension://ponmlkjihgfedcbaponmlkjihgfedcba', trustedExtensionIds: [TRUSTED_ID] }),
    ).toBe(true);
  });

  it('refuses an ID that is a prefix of a listed one', () => {
    expect(
      isUntrustedExtensionOriginOf({ origin: `chrome-extension://${TRUSTED_ID.slice(0, 16)}`, trustedExtensionIds: [TRUSTED_ID] }),
    ).toBe(true);
  });

  it('refuses an ID that extends a listed one', () => {
    expect(isUntrustedExtensionOriginOf({ origin: `chrome-extension://${TRUSTED_ID}x`, trustedExtensionIds: [TRUSTED_ID] })).toBe(true);
  });

  it('refuses every extension origin when the list is empty', () => {
    expect(isUntrustedExtensionOriginOf({ origin: `chrome-extension://${TRUSTED_ID}`, trustedExtensionIds: [] })).toBe(true);
  });

  it('ignores origins that are not extensions, such as localhost', () => {
    expect(isUntrustedExtensionOriginOf({ origin: 'http://localhost:8787', trustedExtensionIds: [] })).toBe(false);
  });

  it('ignores a request without an origin', () => {
    expect(isUntrustedExtensionOriginOf({ origin: null, trustedExtensionIds: [] })).toBe(false);
  });
});

describe('allowedOriginHostnamesOf', () => {
  it('allows only localhost and the listed extension IDs, never a wildcard', () => {
    const origins = allowedOriginHostnamesOf({ trustedExtensionIds: ['abcdefghijklmnopabcdefghijklmnop'] });
    expect(origins).toEqual(['localhost', '127.0.0.1', '[::1]', 'abcdefghijklmnopabcdefghijklmnop']);
    expect(origins.some((origin) => origin.includes('*'))).toBe(false);
  });

  it('allows only localhost when no extension is listed', () => {
    expect(allowedOriginHostnamesOf({ trustedExtensionIds: [] })).toEqual(['localhost', '127.0.0.1', '[::1]']);
  });
});
