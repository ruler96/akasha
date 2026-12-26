import { type NewPasskey, type PasskeyRecord } from './types/directory.types';
import type { authenticationResponseSchema, registrationResponseSchema } from './passkey-schemas';
import type { z } from 'zod';

export type RegistrationResponse = z.infer<typeof registrationResponseSchema>;

export type AuthenticationResponse = z.infer<typeof authenticationResponseSchema>;

export type PasskeyTransport = 'ble' | 'hybrid' | 'internal' | 'nfc' | 'usb';

export type PasskeyOptions = { challenge: string };

export type PasskeyLibrary = {
  registrationOptionsOf(input: { publicOrigin: string; ownerId: string; displayName: string }): Promise<PasskeyOptions>;
  authenticationOptionsOf(input: { publicOrigin: string }): Promise<PasskeyOptions>;
  verifyRegistration(input: {
    publicOrigin: string;
    response: RegistrationResponse;
    expectedChallenge: string;
  }): Promise<NewPasskey | null>;
  verifyAuthentication(input: {
    publicOrigin: string;
    response: AuthenticationResponse;
    expectedChallenge: string;
    passkey: PasskeyRecord;
  }): Promise<number | null>;
};
