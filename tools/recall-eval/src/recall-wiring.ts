import { oauthClientOf } from '@akasha/client/adapters';
import type { OAuthClientPort } from '@akasha/core';

export function recallOauthPortsOf(): { oauthClient: OAuthClientPort } {
  return { oauthClient: oauthClientOf() };
}
