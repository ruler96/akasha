import { describe, expect, it } from 'vitest';
import { assertLocalOrigin, existingOwnerIdOf } from '../scripts/local-origin';

describe('local token script guards', () => {
  it('accepts local origins and refuses any other host', () => {
    expect(assertLocalOrigin({ origin: 'http://localhost:8787' }).hostname).toBe('localhost');
    expect(assertLocalOrigin({ origin: 'http://127.0.0.1:8787' }).hostname).toBe('127.0.0.1');
    expect(() => assertLocalOrigin({ origin: 'https://akasha.dhyegocalota.com.br' })).toThrow('only works against a local server');
    expect(() => assertLocalOrigin({ origin: 'https://localhost.evil.example' })).toThrow('only works against a local server');
  });

  it('accepts only an owner id that is a uuid', () => {
    const ownerId = '00000000-0000-4000-8000-000000000001';
    expect(existingOwnerIdOf({ value: ownerId })).toBe(ownerId);
    expect(() => existingOwnerIdOf({ value: "x'; DROP TABLE owners; --" })).toThrow('The owner id must be a uuid');
  });
});
