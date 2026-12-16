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

export function relyingPartyId({ env }: { env: Cloudflare.Env }): string {
  return new URL(env.PUBLIC_ORIGIN).hostname;
}

export function userHandleOf({ ownerId }: { ownerId: string }): string {
  return isoBase64URL.fromUTF8String(ownerId);
}

export function createRegistrationOptions({
  env,
  ownerId,
  displayName,
  existingCredentialIds,
}: {
  env: Cloudflare.Env;
  ownerId: string;
  displayName: string;
  existingCredentialIds: string[];
}): Promise<PublicKeyCredentialCreationOptionsJSON> {
  return generateRegistrationOptions({
    rpName: RELYING_PARTY_NAME,
    rpID: relyingPartyId({ env }),
    userName: displayName,
    userDisplayName: displayName,
    userID: new TextEncoder().encode(ownerId),
    attestationType: NO_ATTESTATION,
    excludeCredentials: existingCredentialIds.map((id) => ({ id })),
    authenticatorSelection: { residentKey: RESIDENT_KEY, userVerification: USER_VERIFICATION },
  });
}

export function createAuthenticationOptions({ env }: { env: Cloudflare.Env }): Promise<PublicKeyCredentialRequestOptionsJSON> {
  return generateAuthenticationOptions({ rpID: relyingPartyId({ env }), userVerification: USER_VERIFICATION });
}

export async function verifyRegistration({
  env,
  response,
  expectedChallenge,
}: {
  env: Cloudflare.Env;
  response: RegistrationResponse;
  expectedChallenge: string;
}): Promise<NewPasskey | null> {
  try {
    const verification = await verifyRegistrationResponse({
      response,
      expectedChallenge,
      expectedOrigin: env.PUBLIC_ORIGIN,
      expectedRPID: relyingPartyId({ env }),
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
  env,
  response,
  expectedChallenge,
  passkey,
}: {
  env: Cloudflare.Env;
  response: AuthenticationResponse;
  expectedChallenge: string;
  passkey: PasskeyRecord;
}): Promise<number | null> {
  try {
    const verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge,
      expectedOrigin: env.PUBLIC_ORIGIN,
      expectedRPID: relyingPartyId({ env }),
      credential: { id: passkey.credentialId, publicKey: passkey.publicKey, counter: passkey.counter, transports: passkey.transports },
      requireUserVerification: true,
    });
    if (!verification.verified) return null;
    return verification.authenticationInfo.newCounter;
  } catch {
    return null;
  }
}
