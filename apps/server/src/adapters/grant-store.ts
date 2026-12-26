import { z } from 'zod';
import { TOKEN_PART_SEPARATOR } from '../constants';
import { GrantStoreError, GrantStoreFailure } from '../grant-store-error';
import { type GrantStore } from '../types/grants.types';

const GRANT_KEY_PREFIX = 'grant';

const storedGrantSchema = z.object({ refreshTokenId: z.string().optional(), previousRefreshTokenId: z.string().optional() });

function grantKeyOf({ ownerId, grantId }: { ownerId: string; grantId: string }): string {
  return [GRANT_KEY_PREFIX, ownerId, grantId].join(TOKEN_PART_SEPARATOR);
}

async function storedValueOf({ namespace, key }: { namespace: KVNamespace; key: string }): Promise<unknown> {
  try {
    return await namespace.get(key, { type: 'json' });
  } catch {
    throw new GrantStoreError({ failure: GrantStoreFailure.Unavailable });
  }
}

export function grantStoreOf({ namespace }: { namespace: KVNamespace }): GrantStore {
  return {
    async refreshTokenIdsOf({ ownerId, grantId }) {
      const value = await storedValueOf({ namespace, key: grantKeyOf({ ownerId, grantId }) });
      if (value === null) return null;
      const parsed = storedGrantSchema.safeParse(value);
      if (!parsed.success) throw new GrantStoreError({ failure: GrantStoreFailure.Malformed });
      return parsed.data;
    },
  };
}
