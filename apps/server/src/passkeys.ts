import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/server';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import type { z } from 'zod';
import { RELYING_PARTY_NAME } from './constants';
import type { NewPasskey, PasskeyRecord } from './directory';
import type { authenticationResponseSchema, registrationResponseSchema } from './passkey-schemas';

const USER_VERIFICATION = 'required';
const RESIDENT_KEY = 'required';
const NO_ATTESTATION = 'none';

export type RegistrationResponse = z.infer<typeof registrationResponseSchema>;

export type AuthenticationResponse = z.infer<typeof authenticationResponseSchema>;

function relyingPartyIdOf({ publicOrigin }: { publicOrigin: string }): string {
  return new URL(publicOrigin).hostname;
}

export function createRegistrationOptions({
  publicOrigin,
  ownerId,
  displayName,
}: {
  publicOrigin: string;
  ownerId: string;
  displayName: string;
}): Promise<PublicKeyCredentialCreationOptionsJSON> {
  return generateRegistrationOptions({
    rpName: RELYING_PARTY_NAME,
    rpID: relyingPartyIdOf({ publicOrigin }),
    userName: displayName,
    userDisplayName: displayName,
    userID: new TextEncoder().encode(ownerId),
    attestationType: NO_ATTESTATION,
    authenticatorSelection: { residentKey: RESIDENT_KEY, userVerification: USER_VERIFICATION },
  });
}

export function createAuthenticationOptions({ publicOrigin }: { publicOrigin: string }): Promise<PublicKeyCredentialRequestOptionsJSON> {
  return generateAuthenticationOptions({ rpID: relyingPartyIdOf({ publicOrigin }), userVerification: USER_VERIFICATION });
}

export async function verifyRegistration({
  publicOrigin,
  response,
  expectedChallenge,
}: {
  publicOrigin: string;
  response: RegistrationResponse;
  expectedChallenge: string;
}): Promise<NewPasskey | null> {
  try {
    const verification = await verifyRegistrationResponse({
      response,
      expectedChallenge,
      expectedOrigin: publicOrigin,
      expectedRPID: relyingPartyIdOf({ publicOrigin }),
      requireUserVerification: true,
    });
    if (!verification.verified) return null;
    const { credential } = verification.registrationInfo;
    return {
      credentialId: credential.id,
      publicKey: credential.publicKey,
      counter: credential.counter,
      transports: response.response.transports === undefined ? [] : response.response.transports,
    };
  } catch {
    return null;
  }
}

export async function verifyAuthentication({
  publicOrigin,
  response,
  expectedChallenge,
  passkey,
}: {
  publicOrigin: string;
  response: AuthenticationResponse;
  expectedChallenge: string;
  passkey: PasskeyRecord;
}): Promise<number | null> {
  try {
    const verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge,
      expectedOrigin: publicOrigin,
      expectedRPID: relyingPartyIdOf({ publicOrigin }),
      credential: { id: passkey.credentialId, publicKey: passkey.publicKey, counter: passkey.counter, transports: passkey.transports },
      requireUserVerification: true,
    });
    if (!verification.verified) return null;
    return verification.authenticationInfo.newCounter;
  } catch {
    return null;
  }
}
