import { describe, expect, it } from 'vitest';
import { assertLocalOrigin, ownerStatements } from '../scripts/local-origin';

describe('local token script guards', () => {
  it('accepts local origins and refuses any other host', () => {
    expect(assertLocalOrigin({ origin: 'http://localhost:8787' }).hostname).toBe('localhost');
    expect(assertLocalOrigin({ origin: 'http://127.0.0.1:8787' }).hostname).toBe('127.0.0.1');
    expect(() => assertLocalOrigin({ origin: 'https://akasha.dhyegocalota.com.br' })).toThrow('only works against a local server');
    expect(() => assertLocalOrigin({ origin: 'https://localhost.evil.example' })).toThrow('only works against a local server');
  });

  it('builds the owner and passkey inserts with a hex public key', () => {
    const sql = ownerStatements({
      ownerId: 'owner-1',
      displayName: 'Local owner',
      credentialId: 'cred',
      publicKeyHex: 'abcd',
      createdAt: '2026-12-16T00:00:00.000Z',
    });
    expect(sql).toContain(
      "INSERT INTO owners (id, display_name, created_at, locale, locale_source, time_zone, time_zone_source) VALUES ('owner-1'",
    );
    expect(sql).toContain("X'abcd'");
  });
});
