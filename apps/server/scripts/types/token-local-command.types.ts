import type { Fetcher } from '@akasha/client';
import type { ServerDatabase } from '../../src/types/script-ports.types';
import type { Random, RecordDigestPort, Clock, PasskeyAuthenticatorFactory, AgentRole } from '@akasha/core';

export type LocalTokenPorts = {
  httpFetch: Fetcher;
  database: ServerDatabase;
  random: Random;
  digest: RecordDigestPort;
  clock: Clock;
  authenticators: PasskeyAuthenticatorFactory;
};
export type IssuedToken = {
  role: AgentRole;
  ownerId: string;
  clientId: string;
  resource: string;
  access_token: string;
  refresh_token: string;
  expires_in: number;
};
