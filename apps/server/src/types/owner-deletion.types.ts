import type { CollectedPage } from '@akasha/core';
import { OwnerDeletionRefusal } from '../enums';

export type OwnerDirectoryCounts = {
  passkeys: number;
  invites: number;
  connectionBoxes: number;
  boxApprovals: number;
  spentRefreshTokens: number;
  challenges: number;
};

export type OwnerDeletionCounts = OwnerDirectoryCounts & {
  brainSources: number;
  mediaPreparations: number;
  storedObjects: number;
  oauthKeys: number;
};

export type OwnerDeletionStore = {
  countOwnerDirectoryRows: ({ ownerId }: { ownerId: string }) => Promise<OwnerDirectoryCounts>;
  deleteDirectoryRows: ({ ownerId }: { ownerId: string }) => Promise<void>;
  deleteOwnerRow: ({ ownerId, suspendedAt }: { ownerId: string; suspendedAt: string }) => Promise<boolean>;
  startOwnerDeletionAudit: ({ ownerId, removed, at }: { ownerId: string; removed: string; at: string }) => Promise<number>;
  finishOwnerDeletionAudit: ({ auditId, at }: { auditId: number; at: string }) => Promise<void>;
};

export type OauthStateStore = {
  keysPage: ({ prefix, cursor }: { prefix: string; cursor: string | null }) => Promise<CollectedPage<string>>;
  remove: ({ name }: { name: string }) => Promise<void>;
};

export type BrainDeletionStore = {
  sourceCount: ({ ownerId }: { ownerId: string }) => Promise<number>;
  mediaSha256s: ({ ownerId }: { ownerId: string }) => Promise<string[]>;
  destroyPreparation: ({ ownerId, sha256 }: { ownerId: string; sha256: string }) => Promise<void>;
  erase: ({ ownerId }: { ownerId: string }) => Promise<void>;
};

export type OwnerDeletionStores = {
  rows: OwnerDeletionStore;
  oauthState: OauthStateStore;
  brain: BrainDeletionStore;
};

export type OwnerDeletionResult = { refusal: OwnerDeletionRefusal; counts: null } | { refusal: null; counts: OwnerDeletionCounts };
