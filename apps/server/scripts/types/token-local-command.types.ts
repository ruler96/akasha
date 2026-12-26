import {
  AgentRole,
  type Clock,
  type LocalOwnerRepository,
  type PasskeyAuthenticatorFactory,
  type RecordDigestPort,
  type Random,
} from '@akasha/core';
import { type Fetcher } from '@akasha/client';

export type LocalTokenPorts = {
  httpFetch: Fetcher;
  localOwnerRepositoryOf: (target: { persistTo: string | null }) => LocalOwnerRepository;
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

export type VerifierPair = { verifier: string; challenge: string };

export type SignInOptions = { challenge: string };
