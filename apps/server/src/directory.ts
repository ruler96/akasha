import type { AuthenticatorTransport } from '@simplewebauthn/server';
import type { UserLocale } from '@akasha/core';
import { d1DirectoryStoreOf } from './d1-directory-store';

export type OwnerRecord = {
  id: string;
  displayName: string;
  suspendedAt: string | null;
  sessionsValidAfter: string | null;
  userLocale: UserLocale;
};

export type PasskeyRecord = {
  credentialId: string;
  ownerId: string;
  publicKey: Uint8Array<ArrayBuffer>;
  counter: number;
  transports: AuthenticatorTransport[];
  ownerSuspendedAt: string | null;
};

export type PasskeySummary = { credentialId: string; createdAt: string; lastUsedAt: string | null };

export type InviteRecord = { tokenHash: string; label: string; ownerId: string | null };

export type NewPasskey = {
  credentialId: string;
  publicKey: Uint8Array;
  counter: number;
  transports: AuthenticatorTransport[];
};

export class DirectoryUnavailableError extends Error {}

export type DirectoryStore = {
  findOwner: ({ ownerId }: { ownerId: string }) => Promise<OwnerRecord | null>;
  refreshUserLocale: ({ ownerId, userLocale }: { ownerId: string; userLocale: UserLocale }) => Promise<void>;
  setOwnerLocale: ({ ownerId, locale, timeZone }: { ownerId: string; locale: string; timeZone: string }) => Promise<void>;
  findPasskey: ({ credentialId }: { credentialId: string }) => Promise<PasskeyRecord | null>;
  listPasskeys: ({ ownerId }: { ownerId: string }) => Promise<PasskeySummary[]>;
  deletePasskey: ({ ownerId, credentialId, at }: { ownerId: string; credentialId: string; at: string }) => Promise<boolean>;
  recordPasskeyUse: ({
    credentialId,
    previousCounter,
    counter,
    at,
  }: {
    credentialId: string;
    previousCounter: number;
    counter: number;
    at: string;
  }) => Promise<string | null>;
  findOpenInvite: ({ tokenHash, at }: { tokenHash: string; at: string }) => Promise<InviteRecord | null>;
  redeemInvite: ({
    invite,
    ownerId,
    displayName,
    passkey,
    userLocale,
    at,
  }: {
    invite: InviteRecord;
    ownerId: string;
    displayName: string;
    passkey: NewPasskey;
    userLocale: UserLocale;
    at: string;
  }) => Promise<boolean>;
  claimRefreshToken: ({
    tokenHash,
    grantId,
    ownerId,
    at,
    spentBefore,
  }: {
    tokenHash: string;
    grantId: string;
    ownerId: string;
    at: string;
    spentBefore: string;
  }) => Promise<boolean>;
  releaseRefreshToken: ({ tokenHash }: { tokenHash: string }) => Promise<void>;
};

export function findOwner({
  directory,
  ...request
}: { directory: D1Database } & Parameters<DirectoryStore['findOwner']>[0]): ReturnType<DirectoryStore['findOwner']> {
  return d1DirectoryStoreOf({ directory }).findOwner(request);
}

export function refreshUserLocale({
  directory,
  ...request
}: { directory: D1Database } & Parameters<DirectoryStore['refreshUserLocale']>[0]): ReturnType<DirectoryStore['refreshUserLocale']> {
  return d1DirectoryStoreOf({ directory }).refreshUserLocale(request);
}

export function setOwnerLocale({
  directory,
  ...request
}: { directory: D1Database } & Parameters<DirectoryStore['setOwnerLocale']>[0]): ReturnType<DirectoryStore['setOwnerLocale']> {
  return d1DirectoryStoreOf({ directory }).setOwnerLocale(request);
}

export function redeemInvite({
  directory,
  ...request
}: { directory: D1Database } & Parameters<DirectoryStore['redeemInvite']>[0]): ReturnType<DirectoryStore['redeemInvite']> {
  return d1DirectoryStoreOf({ directory }).redeemInvite(request);
}
