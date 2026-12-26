import { oauthClientOf } from '@akasha/client';
import type { OAuthClientPort } from '@akasha/core';

export function oauthClientTestOf(): OAuthClientPort {
  return oauthClientOf();
}
