import { describe, expect, it } from 'vitest';
import { verifierKeyOf } from '../src/verifier-key';

describe('verifierKeyOf', () => {
  it('returns the key when one is set', () => {
    expect(verifierKeyOf({ value: 'test-key' })).toBe('test-key');
  });

  it('returns null when the key is missing or empty, so nothing is sent to the verifier', () => {
    expect(verifierKeyOf({ value: undefined })).toBeNull();
    expect(verifierKeyOf({ value: '' })).toBeNull();
    expect(verifierKeyOf({ value: '   ' })).toBeNull();
  });

  it('trims the surrounding whitespace of a key', () => {
    expect(verifierKeyOf({ value: '  test-key\n' })).toBe('test-key');
  });
});
