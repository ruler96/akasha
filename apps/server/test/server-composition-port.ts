import type { Pause } from '@akasha/core';
import type { OAuthServerInput } from '../src/types/application.types';
import type { OAuthServer } from '../src/oauth-server-port';
import type { ServerStores } from '../src/types/server-stores.types';

export type ServerComposition = {
  pause: Pause;
  oauthServerOf: (input: OAuthServerInput) => OAuthServer;
  connectionCapabilityOf: ServerStores['connectionCapabilityOf'];
};
