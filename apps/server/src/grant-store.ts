import { z } from 'zod';
import { TOKEN_PART_SEPARATOR } from './issued-token';

const GRANT_KEY_PREFIX = 'grant';

export enum GrantStoreFailure {
  Unavailable = 'unavailable',
  Malformed = 'malformed',
}

export class GrantStoreError extends Error {
  readonly failure: GrantStoreFailure;

  constructor({ failure }: { failure: GrantStoreFailure }) {
    super(failure);
    this.failure = failure;
  }
}

export type GrantTokenIds = { refreshTokenId?: string; previousRefreshTokenId?: string };

export type GrantStore = {
  refreshTokenIdsOf: (input: { ownerId: string; grantId: string }) => Promise<GrantTokenIds | null>;
};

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

export function kvGrantStore({ namespace }: { namespace: KVNamespace }): GrantStore {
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
