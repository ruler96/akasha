import type { Sensitivity, UserLocale } from '@akasha/core';

type DirectoryOwnerSeed = {
  ownerId: string;
  displayName: string;
  createdAt: string;
  userLocale: UserLocale;
  edgeCeiling: Sensitivity;
  credentialId: string;
  publicKey: Uint8Array;
  counter: number;
  transports: string[];
};

type DirectoryInviteSeed = {
  tokenHash: string;
  label: string;
  ownerId: string | null;
  createdAt: string;
  expiresAt: string;
};

export type DirectoryTestPort = {
  insertOwner({ owner }: { owner: DirectoryOwnerSeed }): Promise<void>;
  suspendOwner({ ownerId, suspendedAt }: { ownerId: string; suspendedAt: string }): Promise<void>;
  removeOwner({ ownerId }: { ownerId: string }): Promise<void>;
  insertInvite({ invite }: { invite: DirectoryInviteSeed }): Promise<void>;
  countRows({ table }: { table: string }): Promise<number>;
};
