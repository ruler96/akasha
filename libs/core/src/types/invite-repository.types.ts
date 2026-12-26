export type InviteRecord = {
  tokenHash: string;
  label: string;
  ownerId: string | null;
  createdAt: string;
  expiresAt: string;
};
