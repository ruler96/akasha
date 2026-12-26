import { describe, expect, it } from 'vitest';
import { grantStoreOf } from '../../src/adapters/grant-store';

const KEY = 'grant:owner-1:grant-1';
const WELL_FORMED = { refreshTokenId: 'current-hash', previousRefreshTokenId: 'previous-hash' };

function namespaceReturning({ value }: { value: unknown }): { namespace: KVNamespace; asked: unknown[][] } {
  const asked: unknown[][] = [];
  const namespace = {
    get: (...request: unknown[]) => {
      asked.push(request);
      return Promise.resolve(value);
    },
  } as unknown as KVNamespace;
  return { namespace, asked };
}

describe('grantStoreOf', () => {
  it('reads the stored value of the key as json and returns it as it is', async () => {
    const { namespace, asked } = namespaceReturning({ value: WELL_FORMED });
    expect(await grantStoreOf({ namespace }).storedGrantOf({ key: KEY })).toEqual(WELL_FORMED);
    expect(asked).toEqual([[KEY, { type: 'json' }]]);
  });

  it('returns null for a key that is not stored', async () => {
    expect(await grantStoreOf({ namespace: namespaceReturning({ value: null }).namespace }).storedGrantOf({ key: KEY })).toBeNull();
  });

  it('lets the failure of the namespace through', async () => {
    const namespace = { get: () => Promise.reject(new Error('kv down')) } as unknown as KVNamespace;
    await expect(grantStoreOf({ namespace }).storedGrantOf({ key: KEY })).rejects.toThrow('kv down');
  });
});
