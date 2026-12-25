import type {
  AgentRole,
  BoxRecord,
  ChunkKind,
  ConnectionBoxSelection,
  ConnectionBoxState,
  RelationshipReview,
  Sensitivity,
} from '@akasha/core';
import type { SelectionResult } from './types/connection-selection.types';

export enum PasskeyRevocation {
  Revoked = 'revoked',
  NotFound = 'not_found',
  LastPasskey = 'last_passkey',
}
