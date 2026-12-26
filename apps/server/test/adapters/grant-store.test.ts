import { describe, expect, it } from 'vitest';
import { grantStoreOf } from '../../src/adapters/grant-store';
import { GrantStoreError, GrantStoreFailure } from '../../src/grant-store-error';

const OWNER_ID = 'owner-1';
const GRANT_ID = 'grant-1';
const WELL_FORMED = { refreshTokenId: 'current-hash', previousRefreshTokenId: 'previous-hash' };

function namespaceReturning({ value }: { value: unknown }): KVNamespace {
  return { get: () => Promise.resolve(value) } as unknown as KVNamespace;
}

function namespaceFailing(): KVNamespace {
  return { get: () => Promise.reject(new Error('kv down')) } as unknown as KVNamespace;
}

async function failureOf({ promise }: { promise: Promise<unknown> }): Promise<unknown> {
  try {
    await promise;
    return null;
  } catch (error) {
    return error instanceof GrantStoreError ? error.failure : error;
  }
}

describe('grantStoreOf', () => {
  it('returns the refresh token ids of a stored grant', async () => {
    const store = grantStoreOf({ namespace: namespaceReturning({ value: WELL_FORMED }) });
    expect(await store.refreshTokenIdsOf({ ownerId: OWNER_ID, grantId: GRANT_ID })).toEqual(WELL_FORMED);
  });

  it('returns null for a grant that is not stored', async () => {
    const store = grantStoreOf({ namespace: namespaceReturning({ value: null }) });
    expect(await store.refreshTokenIdsOf({ ownerId: OWNER_ID, grantId: GRANT_ID })).toBeNull();
  });

  it.each([['a text'], [{ refreshTokenId: 5 }], [{ previousRefreshTokenId: [] }], [[WELL_FORMED]]])(
    'gives a Malformed failure for a stored grant of the wrong shape: %j',
    async (value) => {
      const store = grantStoreOf({ namespace: namespaceReturning({ value }) });
      expect(await failureOf({ promise: store.refreshTokenIdsOf({ ownerId: OWNER_ID, grantId: GRANT_ID }) })).toBe(
        GrantStoreFailure.Malformed,
      );
    },
  );

  it('gives an Unavailable failure when the namespace fails', async () => {
    const store = grantStoreOf({ namespace: namespaceFailing() });
    expect(await failureOf({ promise: store.refreshTokenIdsOf({ ownerId: OWNER_ID, grantId: GRANT_ID }) })).toBe(
      GrantStoreFailure.Unavailable,
    );
  });
});
