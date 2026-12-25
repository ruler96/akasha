import { PasskeyCredentialType, type PasskeyAssertion, type PasskeyAuthenticator, type PasskeyCeremony } from '@akasha/core';
import type { PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/server';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import { encodeCbor } from './cbor-adapter';
import type { CborValue } from '../types/cbor.types';

export type PasskeyRequestOptions = PublicKeyCredentialRequestOptionsJSON;
export type PasskeyCreationOptions = PublicKeyCredentialCreationOptionsJSON;

export function userIdTextOf({ userId }: { userId: string }): string {
  return isoBase64URL.toUTF8String(userId);
}

const USER_PRESENT_FLAG = 0x01;
const USER_VERIFIED_FLAG = 0x04;
const ATTESTED_CREDENTIAL_FLAG = 0x40;
const CREDENTIAL_ID_BYTES = 16;
const AAGUID_BYTES = 16;
const COSE_KEY_TYPE = 1;
const COSE_ALGORITHM = 3;
const COSE_CURVE = -1;
const COSE_X = -2;
const COSE_Y = -3;
const COSE_EC2 = 2;
const COSE_ES256 = -7;
const COSE_P256 = 1;
const DER_SEQUENCE = 0x30;
const DER_INTEGER = 0x02;
const DER_SIGN_BIT = 0x80;
const COUNTER_BYTES = 4;
const BYTE_MASK = 0xff;
const BYTE_BITS = 8;
const CREATE_TYPE = 'webauthn.create';
const GET_TYPE = 'webauthn.get';
const SIGNING_ALGORITHM = { name: 'ECDSA', hash: 'SHA-256' };
const KEY_ALGORITHM = { name: 'ECDSA', namedCurve: 'P-256' };

export type AuthenticatorFlaws = {
  origin?: string;
  relyingPartyId?: string;
  userVerified?: boolean;
  counter?: number;
  challenge?: string;
};

export type CeremonyInput = PasskeyCeremony & { flaws?: AuthenticatorFlaws };

type ResolvedCeremony = { challenge: string; relyingPartyId: string; origin: string; userVerified: boolean };

function bytesOf(...parts: (Uint8Array | number[])[]): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(parts.flatMap((part) => [...part]));
}

async function sha256(data: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', data as BufferSource));
}

function counterBytes({ counter }: { counter: number }): number[] {
  return Array.from({ length: COUNTER_BYTES }, (_, index) => (counter >> (BYTE_BITS * (COUNTER_BYTES - 1 - index))) & BYTE_MASK);
}

function derInteger({ raw }: { raw: Uint8Array }): number[] {
  const significant = [
    ...raw.slice(
      Math.max(
        raw.findIndex((byte) => byte !== 0),
        0,
      ),
    ),
  ];
  const [first] = significant;
  const needsPadding = first !== undefined && first >= DER_SIGN_BIT;
  const padded = needsPadding ? [0, ...significant] : significant;
  return [DER_INTEGER, padded.length, ...padded];
}

function derSignature({ raw }: { raw: Uint8Array }): Uint8Array<ArrayBuffer> {
  const half = raw.length / 2;
  const body = [...derInteger({ raw: raw.slice(0, half) }), ...derInteger({ raw: raw.slice(half) })];
  return bytesOf([DER_SEQUENCE, body.length, ...body]);
}

export class SoftwareAuthenticator {
  readonly credentialId: Uint8Array<ArrayBuffer>;
  counter = 0;

  private constructor(
    private readonly keyPair: CryptoKeyPair,
    readonly userHandle: Uint8Array<ArrayBuffer>,
    private readonly publicKeyCoordinates: { x: Uint8Array<ArrayBuffer>; y: Uint8Array<ArrayBuffer> },
  ) {
    this.credentialId = crypto.getRandomValues(new Uint8Array(CREDENTIAL_ID_BYTES));
  }

  static async create({ ownerId }: { ownerId: string }): Promise<SoftwareAuthenticator> {
    const keyPair = (await crypto.subtle.generateKey(KEY_ALGORITHM, true, ['sign', 'verify'])) as CryptoKeyPair;
    const jwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
    if (jwk.x === undefined || jwk.y === undefined) throw new Error('Exported key without coordinates');
    const coordinates = { x: isoBase64URL.toBuffer(jwk.x), y: isoBase64URL.toBuffer(jwk.y) };
    return new SoftwareAuthenticator(keyPair, new TextEncoder().encode(ownerId), coordinates);
  }

  get credentialIdText(): string {
    return isoBase64URL.fromBuffer(this.credentialId);
  }

  get publicKeyCose(): Uint8Array<ArrayBuffer> {
    const key = new Map<number, number | Uint8Array>([
      [COSE_KEY_TYPE, COSE_EC2],
      [COSE_ALGORITHM, COSE_ES256],
      [COSE_CURVE, COSE_P256],
      [COSE_X, this.publicKeyCoordinates.x],
      [COSE_Y, this.publicKeyCoordinates.y],
    ]);
    return bytesOf(encodeCbor(key));
  }

  private clientData({ type, ceremony }: { type: string; ceremony: ResolvedCeremony }): Uint8Array<ArrayBuffer> {
    const { challenge, origin } = ceremony;
    return new TextEncoder().encode(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  }

  private async authenticatorData({
    ceremony,
    counter,
    attested,
  }: {
    ceremony: ResolvedCeremony;
    counter: number;
    attested: boolean;
  }): Promise<Uint8Array<ArrayBuffer>> {
    const flags = USER_PRESENT_FLAG | (ceremony.userVerified ? USER_VERIFIED_FLAG : 0) | (attested ? ATTESTED_CREDENTIAL_FLAG : 0);
    const rpIdHash = await sha256(new TextEncoder().encode(ceremony.relyingPartyId));
    const attestedData = attested
      ? bytesOf(new Uint8Array(AAGUID_BYTES), [0, this.credentialId.length], this.credentialId, this.publicKeyCose)
      : bytesOf([]);
    return bytesOf(rpIdHash, [flags], counterBytes({ counter }), attestedData);
  }

  async register({ challenge, relyingPartyId, origin, flaws = {} }: CeremonyInput) {
    const ceremony: ResolvedCeremony = { challenge, relyingPartyId, origin, userVerified: true, ...flaws };
    const authData = await this.authenticatorData({ ceremony, counter: this.counter, attested: true });
    const attestation = new Map<number | string, CborValue>([
      ['fmt', 'none'],
      ['attStmt', new Map<number | string, CborValue>()],
      ['authData', authData],
    ]);
    return {
      id: this.credentialIdText,
      rawId: this.credentialIdText,
      type: PasskeyCredentialType.PublicKey,
      clientExtensionResults: {},
      response: {
        clientDataJSON: isoBase64URL.fromBuffer(this.clientData({ type: CREATE_TYPE, ceremony })),
        attestationObject: isoBase64URL.fromBuffer(bytesOf(encodeCbor(attestation))),
        transports: ['internal'],
      },
    };
  }

  async assert({ challenge, relyingPartyId, origin, flaws = {} }: CeremonyInput): Promise<PasskeyAssertion> {
    this.counter += 1;
    const ceremony: ResolvedCeremony = { challenge, relyingPartyId, origin, userVerified: true, ...flaws };
    const counter = flaws.counter === undefined ? this.counter : flaws.counter;
    const authData = await this.authenticatorData({ ceremony, counter, attested: false });
    const clientData = this.clientData({ type: GET_TYPE, ceremony });
    const signedData = bytesOf(authData, await sha256(clientData));
    const raw = new Uint8Array(await crypto.subtle.sign(SIGNING_ALGORITHM, this.keyPair.privateKey, signedData));
    return {
      id: this.credentialIdText,
      rawId: this.credentialIdText,
      type: PasskeyCredentialType.PublicKey,
      clientExtensionResults: {},
      response: {
        clientDataJSON: isoBase64URL.fromBuffer(clientData),
        authenticatorData: isoBase64URL.fromBuffer(authData),
        signature: isoBase64URL.fromBuffer(derSignature({ raw })),
        userHandle: isoBase64URL.fromBuffer(this.userHandle),
      },
    };
  }
}

export function systemPasskeyAuthenticator({ ownerId }: { ownerId: string }): Promise<PasskeyAuthenticator> {
  return SoftwareAuthenticator.create({ ownerId });
}
