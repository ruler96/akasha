import type {
  AgentRole,
  BoxRecord,
  ChunkKind,
  ConnectionBoxSelection,
  ConnectionBoxState,
  RelationshipReview,
  Sensitivity,
} from '@akasha/core';

export enum PasskeyRevocation {
  Revoked = 'revoked',
  NotFound = 'not_found',
  LastPasskey = 'last_passkey',
}
