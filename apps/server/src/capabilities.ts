import type {
  AgentRole,
  BoxRecord,
  ChunkKind,
  Connection,
  ConnectionBoxSelection,
  RelationshipReview,
  SelectionResult,
  Sensitivity,
} from '@akasha/core';

export enum PasskeyRevocation {
  Revoked = 'revoked',
  NotFound = 'not_found',
  LastPasskey = 'last_passkey',
}

export type PasskeyListing = { credentialIdPrefix: string; createdAt: string; lastUsedAt: string | null };

export type AccountCapabilityPort = {
  listConnections: () => Promise<Connection[]>;
  revokeConnection: ({ grantId }: { grantId: string }) => Promise<boolean>;
  setUserLocale: ({ locale, timeZone }: { locale: string; timeZone: string }) => Promise<void>;
  setEdgeExtractionCeiling: ({ ceiling }: { ceiling: Sensitivity }) => Promise<void>;
  setRelationshipReview: ({ mode }: { mode: RelationshipReview }) => Promise<void>;
  setIgnoredChunkKinds: ({ ignoredKinds }: { ignoredKinds: ChunkKind[] }) => Promise<void>;
  listPasskeys: () => Promise<PasskeyListing[]>;
  revokePasskey: ({ credentialIdPrefix }: { credentialIdPrefix: string }) => Promise<PasskeyRevocation>;
};

export type ConnectionCapabilityPort = {
  selection: () => Promise<ConnectionBoxSelection | null>;
  select: ({
    selection,
    foundBoxes,
    role,
  }: {
    selection: ConnectionBoxSelection;
    foundBoxes: BoxRecord[];
    role: AgentRole;
  }) => Promise<SelectionResult>;
};
