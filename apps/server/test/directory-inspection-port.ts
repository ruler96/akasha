import type { RelationshipReview } from '@akasha/core';

export type PasskeyState = { counter: number; lastUsedAt: string | null };

export type DirectoryInspectionPort = {
  approvalExpiry({ grantId }: { grantId: string }): Promise<string | null>;
  expireApproval({ approvalId, expiresAt }: { approvalId: string; expiresAt: string }): Promise<void>;
  selectionCountOfGrant({ grantId }: { grantId: string }): Promise<number>;
  approvalCountOfGrant({ grantId }: { grantId: string }): Promise<number>;
  selectionCountOfOwner({ ownerId }: { ownerId: string }): Promise<number>;
  challengeExpiry({ challenge }: { challenge: string }): Promise<string | null>;
  challengeOwnerOfBinding({ binding }: { binding: string }): Promise<string | null>;
  challengeValues(): Promise<string[]>;
  ownerExists({ ownerId }: { ownerId: string }): Promise<boolean>;
  ownerDisplayName({ ownerId }: { ownerId: string }): Promise<string | null>;
  renameOwner({ ownerId, displayName }: { ownerId: string; displayName: string }): Promise<void>;
  passkeyCountOfOwner({ ownerId }: { ownerId: string }): Promise<number>;
  passkeyState({ ownerId }: { ownerId: string }): Promise<PasskeyState | null>;
  removePasskeysOfOwner({ ownerId }: { ownerId: string }): Promise<void>;
  inviteUsedAt({ tokenHash }: { tokenHash: string }): Promise<string | null>;
  relationshipReviewOf({ ownerId }: { ownerId: string }): Promise<RelationshipReview>;
  reinstateOwner({ ownerId }: { ownerId: string }): Promise<void>;
};
