import { oauthClientOf } from '@akasha/client';
import type { OAuthClientPort } from '@akasha/core';

export function recallOauthPortsOf(): { oauthClient: OAuthClientPort } {
  return { oauthClient: oauthClientOf() };
}
