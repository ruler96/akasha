import { collectAllPages } from '@akasha/core';
import { OAUTH_GRANT_KEY_PREFIX, OAUTH_KEY_SEPARATOR, OAUTH_TOKEN_KEY_PREFIX } from './constants';
import type { OauthStateStore } from './types/owner-deletion.types';

function oauthPrefixesOf({ ownerId }: { ownerId: string }): string[] {
  return [OAUTH_GRANT_KEY_PREFIX, OAUTH_TOKEN_KEY_PREFIX].map((prefix) => [prefix, ownerId, ''].join(OAUTH_KEY_SEPARATOR));
}

export async function oauthKeysOf({ oauthState, ownerId }: { oauthState: OauthStateStore; ownerId: string }): Promise<string[]> {
  const namesPerPrefix = await Promise.all(
    oauthPrefixesOf({ ownerId }).map((prefix) => collectAllPages({ readPage: ({ cursor }) => oauthState.keysPage({ prefix, cursor }) })),
  );
  return namesPerPrefix.flat();
}

export async function deleteOauthState({ oauthState, ownerId }: { oauthState: OauthStateStore; ownerId: string }): Promise<number> {
  const names = await oauthKeysOf({ oauthState, ownerId });
  await Promise.all(names.map((name) => oauthState.remove({ name })));
  return names.length;
}
