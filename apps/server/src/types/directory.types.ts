import { type PasskeyTransport } from '../passkey-port';
import { type ChunkKind, type RelationshipReview, type Sensitivity, type UserLocale } from '@akasha/core';

export type OwnerRecord = {
  id: string;
  displayName: string;
  suspendedAt: string | null;
  sessionsValidAfter: string | null;
  userLocale: UserLocale;
  edgeCeiling: Sensitivity;
  relationshipReview: RelationshipReview;
  ignoredChunkKinds: ChunkKind[];
};

export type PasskeyRecord = {
  credentialId: string;
  ownerId: string;
  publicKey: Uint8Array<ArrayBuffer>;
  counter: number;
  transports: PasskeyTransport[];
  ownerSuspendedAt: string | null;
};

export type PasskeySummary = { credentialId: string; createdAt: string; lastUsedAt: string | null };

export type InviteRecord = { tokenHash: string; label: string; ownerId: string | null };

export type NewPasskey = {
  credentialId: string;
  publicKey: Uint8Array;
  counter: number;
  transports: PasskeyTransport[];
};
