import type { OwnerDeletionMode } from '../enums';

export type OwnerDeletionArguments = { ownerId: string; confirmation: string; mode: OwnerDeletionMode; isRemote: boolean };
