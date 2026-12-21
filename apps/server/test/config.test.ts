import { describe, expect, it } from 'vitest';
import { BindingName, ConfigKey, ConfigurationError, publicOriginOf, requiredBindingOf, requiredConfigOf } from '../src/config';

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
