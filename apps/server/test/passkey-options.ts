import type { SoftwareAuthenticator } from '@akasha/software-authenticator';

export type AuthenticatorFlaws = NonNullable<Parameters<SoftwareAuthenticator['assert']>[0]['flaws']>;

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
