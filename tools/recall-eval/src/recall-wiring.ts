import { oauthClientOf } from '@akasha/client/adapters/oauth-client';
import { tokenFailureOf, type OAuthClientPort } from '@akasha/core';

export function recallOauthPortsOf(): { oauthClient: OAuthClientPort } {
  return { oauthClient: oauthClientOf({ tokenFailureOf }) };
}
