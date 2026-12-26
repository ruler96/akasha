import { type ChunkKind, type RelationshipReview, type Sensitivity, type UserLocale } from '@akasha/core';
import { type AccountCapabilityPort } from '../account-capability-port';
import { type ConnectionCapabilityPort } from '../connection-capability-port';
import { type BrainGrant } from './brain-core.types';
import { type BrainStub } from './brain-stub.types';

export type OpenBrain = {
  brain: BrainStub;
  grant: BrainGrant;
  ownerId: string;
  userLocale: UserLocale;
  edgeCeiling: Sensitivity;
  relationshipReview: RelationshipReview;
  ignoredChunkKinds: ChunkKind[];
  account: AccountCapabilityPort | null;
  connection: ConnectionCapabilityPort;
};
