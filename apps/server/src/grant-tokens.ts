import { z } from 'zod';
import { GrantStoreError, GrantStoreFailure } from './grants';
import { TOKEN_PART_SEPARATOR } from './issued-token';
import type { GrantTokenIds } from './types/grants.types';
import type { GrantStore } from './grant-port';

const GRANT_KEY_PREFIX = 'grant';

const storedGrantSchema = z.object({ refreshTokenId: z.string().optional(), previousRefreshTokenId: z.string().optional() });

function grantKeyOf({ ownerId, grantId }: { ownerId: string; grantId: string }): string {
  return [GRANT_KEY_PREFIX, ownerId, grantId].join(TOKEN_PART_SEPARATOR);
}

async function storedValueOf({ grants, key }: { grants: GrantStore; key: string }): Promise<unknown> {
  try {
    return await grants.storedGrantOf({ key });
  } catch {
    throw new GrantStoreError({ failure: GrantStoreFailure.Unavailable });
  }
}

export async function refreshTokenIdsOf({
  grants,
  ownerId,
  grantId,
}: {
  grants: GrantStore;
  ownerId: string;
  grantId: string;
}): Promise<GrantTokenIds | null> {
  const value = await storedValueOf({ grants, key: grantKeyOf({ ownerId, grantId }) });
  if (value === null) return null;
  const parsed = storedGrantSchema.safeParse(value);
  if (!parsed.success) throw new GrantStoreError({ failure: GrantStoreFailure.Malformed });
  return parsed.data;
}
