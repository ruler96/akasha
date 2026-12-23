import type { AuthenticatorTransport } from '@simplewebauthn/server';
import { z } from 'zod';

const KNOWN_TRANSPORTS: string[] = ['ble', 'hybrid', 'internal', 'nfc', 'usb'] satisfies AuthenticatorTransport[];

function isKnownTransport(transport: string): transport is AuthenticatorTransport {
  return KNOWN_TRANSPORTS.includes(transport);
}

const base64UrlSchema = z.string().min(1).max(8192);

const sharedResponseFields = {
  id: base64UrlSchema,
  rawId: base64UrlSchema,
  type: z.literal('public-key'),
  authenticatorAttachment: z.enum(['platform', 'cross-platform']).optional(),
  clientExtensionResults: z.record(z.string(), z.unknown()),
};

export const browserLocaleSchema = z.object({ language: z.string().optional(), timeZone: z.string().optional() });

export const registrationResponseSchema = z.object({
  ...sharedResponseFields,
  response: z.object({
    clientDataJSON: base64UrlSchema,
    attestationObject: base64UrlSchema,
    transports: z
      .array(z.string())
      .transform((transports) => transports.filter(isKnownTransport))
      .optional(),
  }),
});

export const authenticationResponseSchema = z.object({
  ...sharedResponseFields,
  response: z.object({
    clientDataJSON: base64UrlSchema,
    authenticatorData: base64UrlSchema,
    signature: base64UrlSchema,
    userHandle: base64UrlSchema.optional(),
  }),
});
