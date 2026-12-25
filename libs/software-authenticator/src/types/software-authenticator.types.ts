import type { PasskeyCeremony } from '@akasha/core';

export type AuthenticatorFlaws = {
  origin?: string;
  relyingPartyId?: string;
  userVerified?: boolean;
  counter?: number;
  challenge?: string;
};

export type CeremonyInput = PasskeyCeremony & { flaws?: AuthenticatorFlaws };
