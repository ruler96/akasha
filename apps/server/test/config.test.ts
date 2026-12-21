import { describe, expect, it } from 'vitest';
import { ConfigKey, ConfigurationError, presentConfigOf, requiredConfigOf } from '../src/config';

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
