import { describe, expect, it } from 'vitest';
import { ConfigKey, ConfigurationError, requiredConfigOf } from '../src/config';

describe('requiredConfigOf', () => {
  it('returns a configured value', () => {
    expect(requiredConfigOf({ key: ConfigKey.PublicOrigin, value: 'https://akasha.example' })).toBe('https://akasha.example');
  });

  it('throws a typed configuration error for a missing value', () => {
    expect(() => requiredConfigOf({ key: ConfigKey.PublicOrigin, value: undefined })).toThrow(ConfigurationError);
  });

  it('names the Jev System One URL when it is missing, so a deploy without it fails loudly', () => {
    expect(() => requiredConfigOf({ key: ConfigKey.JevSystemOneUrl, value: undefined })).toThrow(
      `Missing configuration: ${ConfigKey.JevSystemOneUrl}`,
    );
    expect(ConfigKey.JevSystemOneUrl).toBe('JEV_SYSTEM_ONE_URL');
  });

  it('keeps an empty value as configured, so an empty allowlist is valid', () => {
    expect(requiredConfigOf({ key: ConfigKey.TrustedRedirectUris, value: '' })).toBe('');
  });
});
