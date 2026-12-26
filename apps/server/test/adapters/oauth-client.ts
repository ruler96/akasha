import { oauthClientOf } from '@akasha/client';
import type { OAuthClientPort } from '@akasha/core';

export function testOauthClientOf(): OAuthClientPort {
  return oauthClientOf();
}
