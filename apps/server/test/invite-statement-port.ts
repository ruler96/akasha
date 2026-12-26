export type InviteStatementPort = {
  expectedOf({
    tokenHash,
    label,
    ownerId,
    createdAt,
    expiresAt,
  }: {
    tokenHash: string;
    label: string;
    ownerId: string | null;
    createdAt: string;
    expiresAt: string;
  }): string;
  isInsert({ statement }: { statement: string }): boolean;
};
