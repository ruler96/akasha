import { oauthClientOf } from '@akasha/client/adapters/oauth-client';
import { tokenFailureOf, type OAuthClientPort } from '@akasha/core';

export function oauthClientTestOf(): OAuthClientPort {
  return oauthClientOf({ tokenFailureOf });
}
