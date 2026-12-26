import {
  type ChunkKind,
  type LocaleSource,
  type NewOwnerSettings,
  type RelationshipReview,
  type Sensitivity,
  type UserLocale,
} from '@akasha/core';
import { type OwnerRecord, type PasskeyRecord, type PasskeySummary, type InviteRecord, type NewPasskey } from './types/directory.types';

export type DirectoryStore = {
  findOwner: ({ ownerId }: { ownerId: string }) => Promise<OwnerRecord | null>;
  refreshUserLocale: ({
    ownerId,
    userLocale,
    overwritableSources,
  }: {
    ownerId: string;
    userLocale: UserLocale;
    overwritableSources: LocaleSource[];
  }) => Promise<void>;
  setOwnerLocale: ({ ownerId, locale, timeZone }: { ownerId: string; locale: string; timeZone: string }) => Promise<void>;
  setOwnerEdgeCeiling: ({ ownerId, ceiling }: { ownerId: string; ceiling: Sensitivity }) => Promise<void>;
  setOwnerRelationshipReview: ({ ownerId, mode }: { ownerId: string; mode: RelationshipReview }) => Promise<void>;
  setOwnerIgnoredChunkKinds: ({ ownerId, ignoredKinds }: { ownerId: string; ignoredKinds: ChunkKind[] }) => Promise<void>;
  findPasskey: ({ credentialId }: { credentialId: string }) => Promise<PasskeyRecord | null>;
  listPasskeys: ({ ownerId }: { ownerId: string }) => Promise<PasskeySummary[]>;
  deletePasskey: ({
    ownerId,
    credentialId,
    passkeyCount,
    at,
  }: {
    ownerId: string;
    credentialId: string;
    passkeyCount: number;
    at: string;
  }) => Promise<boolean>;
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
  createOwnerFromInvite: ({
    invite,
    ownerId,
    displayName,
    passkey,
    userLocale,
    newOwnerSettings,
    at,
  }: {
    invite: InviteRecord;
    ownerId: string;
    displayName: string;
    passkey: NewPasskey;
    userLocale: UserLocale;
    newOwnerSettings: NewOwnerSettings;
    at: string;
  }) => Promise<boolean>;
  addPasskeyFromInvite: ({
    invite,
    ownerId,
    passkey,
    userLocale,
    overwritableSources,
    at,
  }: {
    invite: InviteRecord;
    ownerId: string;
    passkey: NewPasskey;
    userLocale: UserLocale;
    overwritableSources: LocaleSource[];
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
