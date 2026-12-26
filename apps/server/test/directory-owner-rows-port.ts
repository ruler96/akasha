type OwnerScopedRowsSeed = {
  ownerId: string;
  grantId: string;
  seenAt: string;
  expiresAt: string;
  displayName: string;
};

type SpentRefreshTokenSeed = { tokenHash: string; grantId: string; ownerId: string; spentAt: string };

type OwnerDeletionAudit = { startedAt: string; finishedAt: string | null; removed: string };

export type DirectoryOwnerRowsPort = {
  insertOwnerScopedRows({ rows }: { rows: OwnerScopedRowsSeed }): Promise<void>;
  ownerScopedRowCounts({ ownerId }: { ownerId: string }): Promise<Record<string, number>>;
  ownerRowCount({ ownerId }: { ownerId: string }): Promise<number>;
  brainRecoveryEventCount({ ownerId }: { ownerId: string }): Promise<number>;
  deletionAudits({ ownerId }: { ownerId: string }): Promise<OwnerDeletionAudit[]>;
  insertSpentRefreshToken({ token }: { token: SpentRefreshTokenSeed }): Promise<void>;
  spentRefreshTokenCount({ tokenHash }: { tokenHash: string }): Promise<number>;
};
