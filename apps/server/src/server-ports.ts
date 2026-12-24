import type { RateLimiter } from '@akasha/core';
import type { BrainStub } from './brain-stub';
import type { RecoveryEvents } from './brain-recovery';
import type { GrantStore } from './grants';
import type { ServerStores } from './server-stores';

export type ServerLimiters = {
  authorize: RateLimiter;
  invite: RateLimiter;
  register: RateLimiter;
  token: RateLimiter;
  mcp: RateLimiter;
};

export type ServerPorts = {
  stores: ServerStores;
  grants: GrantStore;
  limiters: ServerLimiters;
  brainOf: ({ ownerId }: { ownerId: string }) => BrainStub;
  recoveryEvents: RecoveryEvents;
  publicOrigin: string;
  trustedRedirectUris: string;
  operatorToken: string | undefined;
};
