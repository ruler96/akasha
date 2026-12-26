import { OwnerDeletionRefusal } from '../enums';
import { type OwnerDeletionStore, type OauthStateStore, type BrainDeletionStore } from '../owner-deletion-port';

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

export type OwnerDeletionStores = {
  rows: OwnerDeletionStore;
  oauthState: OauthStateStore;
  brain: BrainDeletionStore;
};

export type OwnerDeletionResult = { refusal: OwnerDeletionRefusal; counts: null } | { refusal: null; counts: OwnerDeletionCounts };
