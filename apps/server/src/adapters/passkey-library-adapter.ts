import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { RELYING_PARTY_NAME } from '../constants';
import { type NewPasskey, type PasskeyRecord } from '../types/directory.types';
import type { PasskeyLibrary, PasskeyOptions, RegistrationResponse, AuthenticationResponse } from '../passkey-port';

const USER_VERIFICATION = 'required';
const RESIDENT_KEY = 'required';
const NO_ATTESTATION = 'none';

function relyingPartyIdOf({ publicOrigin }: { publicOrigin: string }): string {
  return new URL(publicOrigin).hostname;
}

function registrationOptionsOf({
  publicOrigin,
  ownerId,
  displayName,
}: {
  publicOrigin: string;
  ownerId: string;
  displayName: string;
}): Promise<PasskeyOptions> {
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

function authenticationOptionsOf({ publicOrigin }: { publicOrigin: string }): Promise<PasskeyOptions> {
  return generateAuthenticationOptions({ rpID: relyingPartyIdOf({ publicOrigin }), userVerification: USER_VERIFICATION });
}

async function verifyRegistration({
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

async function verifyAuthentication({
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

export function systemPasskeyLibraryOf(): PasskeyLibrary {
  return {
    registrationOptionsOf,
    authenticationOptionsOf,
    verifyRegistration,
    verifyAuthentication,
  };
}
