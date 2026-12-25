import type { RateLimiter } from '@akasha/core';
import type { BrainStub } from './brain-stub';

export type BrainRouter = ({ ownerId }: { ownerId: string }) => BrainStub;
import type { RecoveryEvents } from './brain-recovery';
import type { GrantStore } from './grants';
import type { PasskeyLibrary } from './passkey-port';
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
  brainOf: BrainRouter;
  recoveryEvents: RecoveryEvents;
  passkeys: PasskeyLibrary;
  publicOrigin: string;
  trustedRedirectUris: string;
  operatorToken: string | null;
};
