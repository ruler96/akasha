import type { OwnerLocaleRow, OwnerRow } from './types/directory-database.types';

export type DirectoryInspectionPort = {
  renameTable({ from, to }: { from: string; to: string }): void;
  ownerRows(): OwnerRow[];
  storedOwnerIds(): string[];
  ownerLocaleRows(): OwnerLocaleRow[];
  suspendOwner({ ownerId, suspendedAt }: { ownerId: string; suspendedAt: string }): void;
};
