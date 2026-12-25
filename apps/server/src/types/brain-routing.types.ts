import type { BrainStub } from './brain-stub.types';
import type { BrainGrant } from './brain-core.types';
import type { UserLocale, Sensitivity, RelationshipReview, ChunkKind } from '@akasha/core';
import type { AccountCapabilityPort, ConnectionCapabilityPort } from './capabilities.types';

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
