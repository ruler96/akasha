import { describe, expect, it } from 'vitest';
import { ConfigKey, ConfigurationError, requiredConfigOf } from '../src/config';

describe('requiredConfigOf', () => {
  it('returns a configured value', () => {
    expect(requiredConfigOf({ key: ConfigKey.PublicOrigin, value: 'https://akasha.example' })).toBe('https://akasha.example');
  });

  it('throws a typed configuration error for a missing value', () => {
    expect(() => requiredConfigOf({ key: ConfigKey.PublicOrigin, value: undefined })).toThrow(ConfigurationError);
  });

  it('treats an empty value as missing', () => {
    expect(() => requiredConfigOf({ key: ConfigKey.TrustedRedirectUris, value: '' })).toThrow(ConfigurationError);
  });
});
