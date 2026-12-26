import { oauthClientOf } from '@akasha/client/adapters/oauth-client';
import type { OAuthClientPort } from '@akasha/core';

export function oauthClientTestOf(): OAuthClientPort {
  return oauthClientOf();
}
