import { describe, expect, it } from 'vitest';
import { ConfigKey, ConfigurationError, requiredConfigOf } from '../src/config';

describe('requiredConfigOf', () => {
  it('returns a configured value', () => {
    expect(requiredConfigOf({ key: ConfigKey.PublicOrigin, value: 'https://akasha.example' })).toBe('https://akasha.example');
  });

  it('throws a typed configuration error for a missing value', () => {
    expect(() => requiredConfigOf({ key: ConfigKey.PublicOrigin, value: undefined })).toThrow(ConfigurationError);
  });

  it('keeps an empty value as configured, so an empty allowlist is valid', () => {
    expect(requiredConfigOf({ key: ConfigKey.TrustedRedirectUris, value: '' })).toBe('');
  });
});
