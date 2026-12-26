import { oauthClientOf } from '@akasha/client/adapters/oauth-client';
import { tokenFailureOf, type OAuthClientPort } from '@akasha/core';

export function testOauthClientOf(): OAuthClientPort {
  return oauthClientOf({ tokenFailureOf });
}
