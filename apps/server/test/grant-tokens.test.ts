import { describe, expect, it } from 'vitest';
import { refreshTokenIdsOf } from '../src/grant-tokens';
import { GrantStoreError, GrantStoreFailure } from '../src/grants';
import type { GrantStore } from '../src/types/grants.types';

const OWNER_ID = 'owner-1';
const GRANT_ID = 'grant-1';
const WELL_FORMED = { refreshTokenId: 'current-hash', previousRefreshTokenId: 'previous-hash' };

function grantsReturning({ value, keys }: { value: unknown; keys: string[] }): GrantStore {
  return {
    storedGrantOf: ({ key }) => {
      keys.push(key);
      return Promise.resolve(value);
    },
  };
}

async function failureOf({ promise }: { promise: Promise<unknown> }): Promise<unknown> {
  try {
    await promise;
    return null;
  } catch (error) {
    return error instanceof GrantStoreError ? error.failure : error;
  }
}

describe('refreshTokenIdsOf', () => {
  it('returns the refresh token ids of a stored grant, reading the key of the owner and the grant', async () => {
    const keys: string[] = [];
    const grants = grantsReturning({ value: WELL_FORMED, keys });
    expect(await refreshTokenIdsOf({ grants, ownerId: OWNER_ID, grantId: GRANT_ID })).toEqual(WELL_FORMED);
    expect(keys).toEqual([`grant:${OWNER_ID}:${GRANT_ID}`]);
  });

  it('returns null for a grant that is not stored', async () => {
    const grants = grantsReturning({ value: null, keys: [] });
    expect(await refreshTokenIdsOf({ grants, ownerId: OWNER_ID, grantId: GRANT_ID })).toBeNull();
  });

  it.each([['a text'], [{ refreshTokenId: 5 }], [{ previousRefreshTokenId: [] }], [[WELL_FORMED]]])(
    'gives a Malformed failure for a stored grant of the wrong shape: %j',
    async (value) => {
      const grants = grantsReturning({ value, keys: [] });
      expect(await failureOf({ promise: refreshTokenIdsOf({ grants, ownerId: OWNER_ID, grantId: GRANT_ID }) })).toBe(
        GrantStoreFailure.Malformed,
      );
    },
  );

  it('gives an Unavailable failure when the store fails', async () => {
    const grants: GrantStore = { storedGrantOf: () => Promise.reject(new Error('kv down')) };
    expect(await failureOf({ promise: refreshTokenIdsOf({ grants, ownerId: OWNER_ID, grantId: GRANT_ID }) })).toBe(
      GrantStoreFailure.Unavailable,
    );
  });
});
