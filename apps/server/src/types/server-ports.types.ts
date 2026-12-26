import { type RateLimiter } from '@akasha/core';
import { type BrainStub } from './brain-stub.types';
import { type RecoveryEvents } from './brain-recovery.types';
import { type GrantStore } from './grants.types';
import { type PasskeyLibrary } from '../passkey-port';
import { type ServerStores } from './server-stores.types';

export type BrainRouter = ({ ownerId }: { ownerId: string }) => BrainStub;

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
