import { resolvedUserLocaleOf, type UserLocale } from '@akasha/core';
import { type DirectoryStore } from './types/directory.types';

export async function storedUserLocaleOf({
  directory,
  ownerId,
  detected,
}: {
  directory: DirectoryStore;
  ownerId: string;
  detected: UserLocale;
}): Promise<UserLocale | null> {
  const owner = await directory.findOwner({ ownerId });
  if (owner === null) return null;
  return resolvedUserLocaleOf({ current: owner.userLocale, detected });
}
