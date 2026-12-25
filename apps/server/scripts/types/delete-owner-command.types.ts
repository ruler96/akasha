import { OwnerDeletionMode } from '../../src/enums';

export type OwnerDeletionArguments = { ownerId: string; confirmation: string; mode: OwnerDeletionMode; isRemote: boolean };
