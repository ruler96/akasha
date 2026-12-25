import type { PasskeyCeremony, PasskeyAssertion } from './types/passkey-authenticator.types';

export type PasskeyAuthenticator = {
  credentialIdText: string;
  publicKeyCose: Uint8Array;
  assert: (ceremony: PasskeyCeremony) => Promise<PasskeyAssertion>;
};

export type PasskeyAuthenticatorFactory = { create: ({ ownerId }: { ownerId: string }) => Promise<PasskeyAuthenticator> };
