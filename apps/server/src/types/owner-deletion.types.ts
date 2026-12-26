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
  keysOf: ({ ownerId }: { ownerId: string }) => Promise<string[]>;
  deleteAll: ({ ownerId }: { ownerId: string }) => Promise<number>;
};

export type BrainDeletionStore = {
  sourceCount: ({ ownerId }: { ownerId: string }) => Promise<number>;
  mediaSha256s: ({ ownerId }: { ownerId: string }) => Promise<string[]>;
  destroyPreparations: ({ ownerId, sha256s }: { ownerId: string; sha256s: string[] }) => Promise<void>;
  erase: ({ ownerId }: { ownerId: string }) => Promise<void>;
};

export type OwnerDeletionStores = {
  rows: OwnerDeletionStore;
  oauthState: OauthStateStore;
  brain: BrainDeletionStore;
};

export type OwnerDeletionResult = { refusal: OwnerDeletionRefusal; counts: null } | { refusal: null; counts: OwnerDeletionCounts };
