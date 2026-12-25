import type { PasskeyCredentialType } from '../passkey-authenticator';

export type PasskeyCeremony = { challenge: string; relyingPartyId: string; origin: string };

export type PasskeyAssertion = {
  id: string;
  rawId: string;
  type: PasskeyCredentialType;
  clientExtensionResults: Record<string, never>;
  response: { clientDataJSON: string; authenticatorData: string; signature: string; userHandle: string };
};
