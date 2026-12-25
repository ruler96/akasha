import type { PasskeyCeremony } from '@akasha/core';

export type AuthenticatorFlaws = {
  origin?: string;
  relyingPartyId?: string;
  userVerified?: boolean;
  counter?: number;
  challenge?: string;
};

export type CeremonyInput = PasskeyCeremony & { flaws?: AuthenticatorFlaws };

export type PasskeyRequestOptions = {
  challenge: string;
  rpId: string;
  userVerification: string;
  allowCredentials?: { id: string }[];
};

export type PasskeyCreationOptions = {
  challenge: string;
  excludeCredentials: { id: string }[];
  user: { id: string; name: string; displayName: string };
};

export type ResolvedCeremony = { challenge: string; relyingPartyId: string; origin: string; userVerified: boolean };
